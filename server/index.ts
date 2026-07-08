import cors from 'cors';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto, { randomUUID } from 'node:crypto';
import multer from 'multer';
import { Server } from 'socket.io';

function loadDotEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    const rawValue = trimmed.slice(index + 1).trim();
    if (!key || process.env[key] !== undefined) continue;
    process.env[key] = rawValue.replace(/^['"]|['"]$/g, '');
  }
}

loadDotEnvFile();

const PORT = Number(process.env.PORT || 3001);
const SESSION_COOKIE = 'hat_session';
const SESSION_DAYS = 14;
const DEFAULT_JUDGES = [
  {
    username: (process.env.JUDGE_1_USERNAME || 'judge1').toLowerCase(),
    password: process.env.JUDGE_1_PASSWORD || 'Judge@12345',
    displayName: process.env.JUDGE_1_DISPLAY_NAME || 'قاضی اول'
  },
  {
    username: (process.env.JUDGE_2_USERNAME || 'judge2').toLowerCase(),
    password: process.env.JUDGE_2_PASSWORD || 'Judge@12345',
    displayName: process.env.JUDGE_2_DISPLAY_NAME || 'قاضی دوم'
  }
];
const DEFAULT_JUDGE_USERNAMES = new Set(DEFAULT_JUDGES.map(judge => judge.username));
const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
const DB_FILE = path.join(DATA_DIR, 'hat-judge-db.json');

const JUDGE_CARD_DEFAULT = {
  holderName: process.env.JUDGE_CARD_HOLDER || 'قاضی کلاه',
  cardNumber: process.env.JUDGE_CARD_NUMBER || '0000-0000-0000-0000',
  sheba: process.env.JUDGE_SHEBA || 'IR000000000000000000000000',
  note: 'پرداخت فقط بعد از تایید اطلاعات توسط قاضی انجام شود.'
};

type AccountType = 'user' | 'judge';
type RoomRole = 'seller' | 'buyer' | 'judge';

type DealStage =
  | 'WAITING_PARTNER'
  | 'WAITING_SELLER_INFO'
  | 'SELLER_INFO_SENT'
  | 'INFO_REJECTED'
  | 'INFO_ACCEPTED_WAITING_CARD'
  | 'CARD_SENT_WAITING_PAYMENT'
  | 'BUYER_DEPOSIT_RECEIPT_SENT'
  | 'FINAL_AMOUNT_APPROVED';

type ChatMessageKind =
  | 'system'
  | 'seller'
  | 'buyer'
  | 'judge'
  | 'card'
  | 'decision'
  | 'payment'
  | 'receipt'
  | 'commission'
  | 'final';

interface UserRecord {
  id: string;
  displayName: string;
  username: string;
  email?: string;
  passwordHash: string;
  accountType: AccountType;
  createdAt: string;
}

interface SessionRecord {
  id: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

interface UploadedFileRecord {
  id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  path: string;
  uploadedAt: string;
}

interface MessageAttachment {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  downloadUrl?: string;
  visibleToJudgeOnly: boolean;
}

interface ChatMessage {
  id: string;
  role: RoomRole | 'system';
  kind: ChatMessageKind;
  text: string;
  createdAt: string;
  attachment?: MessageAttachment;
}

interface SellerInfo {
  id: string;
  title: string;
  price: string;
  accountUsername: string;
  description: string;
  extraNotes: string;
  sentAt: string;
  review?: {
    decision: 'accepted' | 'rejected';
    reason?: string;
    reviewedAt: string;
  };
  files: UploadedFileRecord[];
}

interface CardInfo {
  holderName: string;
  cardNumber: string;
  sheba: string;
  note?: string;
  sentAt: string;
}

interface PaymentReport {
  trackingCode: string;
  paidAmount: string;
  depositDate: string;
  note?: string;
  reportedAt: string;
  receipt: UploadedFileRecord;
}

interface FinalApproval {
  finalAmount: string;
  note?: string;
  approvedAt: string;
}

interface JudgeNotification {
  id: string;
  roomId: string;
  text: string;
  createdAt: string;
  read: boolean;
}

interface RoomState {
  roomId: string;
  title: string;
  stage: DealStage;
  sellerId?: string;
  buyerId?: string;
  judgeId?: string;
  baseCommissionPercent: 5 | 10 | 15;
  tipPercent: number;
  sellerInfo?: SellerInfo;
  cardInfo?: CardInfo;
  paymentReport?: PaymentReport;
  finalApproval?: FinalApproval;
  messages: ChatMessage[];
  notifications: JudgeNotification[];
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
}

interface DatabaseShape {
  version: number;
  users: UserRecord[];
  sessions: SessionRecord[];
  rooms: RoomState[];
}

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db: DatabaseShape = loadDb();

function nowIso() {
  return new Date().toISOString();
}

function loadDb(): DatabaseShape {
  if (!fs.existsSync(DB_FILE)) {
    const fresh: DatabaseShape = { version: 1, users: [], sessions: [], rooms: [] };
    fs.writeFileSync(DB_FILE, JSON.stringify(fresh, null, 2), 'utf8');
    return fresh;
  }
  const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as Partial<DatabaseShape>;
  return {
    version: parsed.version || 1,
    users: parsed.users || [],
    sessions: parsed.sessions || [],
    rooms: parsed.rooms || []
  };
}

function saveDb() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function pruneExpiredSessions() {
  const before = db.sessions.length;
  const now = Date.now();
  db.sessions = db.sessions.filter(session => new Date(session.expiresAt).getTime() > now);
  if (db.sessions.length !== before) saveDb();
}

function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string) {
  const [salt, hash] = storedHash.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.pbkdf2Sync(password, salt, 120000, 64, 'sha512').toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
}

function isJudgeUser(user: UserRecord) {
  return user.accountType === 'judge' && DEFAULT_JUDGE_USERNAMES.has(user.username.toLowerCase());
}

function ensureDefaultJudgeUsers() {
  let changed = false;

  for (const user of db.users) {
    if (user.accountType === 'judge' && !DEFAULT_JUDGE_USERNAMES.has(user.username.toLowerCase())) {
      user.accountType = 'user';
      changed = true;
    }
  }

  for (const judge of DEFAULT_JUDGES) {
    const existing = db.users.find(user => user.username.toLowerCase() === judge.username);
    if (existing) {
      if (existing.accountType !== 'judge' || existing.displayName !== judge.displayName) {
        existing.accountType = 'judge';
        existing.displayName = judge.displayName;
        changed = true;
      }
    } else {
      db.users.push({
        id: randomUUID(),
        displayName: judge.displayName,
        username: judge.username,
        passwordHash: hashPassword(judge.password),
        accountType: 'judge',
        createdAt: nowIso()
      });
      changed = true;
    }
  }

  if (changed) saveDb();
}

function parseCookies(req: express.Request) {
  const raw = req.headers.cookie || '';
  return Object.fromEntries(raw.split(';').map(part => {
    const index = part.indexOf('=');
    if (index === -1) return ['', ''];
    return [decodeURIComponent(part.slice(0, index).trim()), decodeURIComponent(part.slice(index + 1).trim())];
  }).filter(([key]) => key));
}

function publicUser(user: UserRecord) {
  return {
    id: user.id,
    displayName: user.displayName,
    username: user.username,
    accountType: user.accountType
  };
}

function setSessionCookie(res: express.Response, sessionId: string) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(sessionId)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`);
}

function clearSessionCookie(res: express.Response) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

function createSession(userId: string, res: express.Response) {
  pruneExpiredSessions();
  const session: SessionRecord = {
    id: crypto.randomBytes(32).toString('hex'),
    userId,
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  };
  db.sessions.push(session);
  saveDb();
  setSessionCookie(res, session.id);
}

function optionalUser(req: express.Request) {
  pruneExpiredSessions();
  const sessionId = parseCookies(req)[SESSION_COOKIE];
  if (!sessionId) return undefined;
  const session = db.sessions.find(item => item.id === sessionId);
  if (!session) return undefined;
  return db.users.find(user => user.id === session.userId);
}

function requireUser(req: express.Request) {
  const user = optionalUser(req);
  if (!user) {
    const error = new Error('نشست معتبر نیست. لطفاً دوباره وارد شوید.');
    (error as Error & { status?: number }).status = 401;
    throw error;
  }
  return user;
}

function getUserByUsername(username: string) {
  return db.users.find(user => user.username.toLowerCase() === username.toLowerCase());
}

function getRoom(roomId: string) {
  const normalized = roomId.trim().toUpperCase();
  const room = db.rooms.find(item => item.roomId === normalized);
  if (!room) {
    const error = new Error('روم پیدا نشد. ID روم را درست وارد کن.');
    (error as Error & { status?: number }).status = 404;
    throw error;
  }
  return room;
}

function userName(userId?: string) {
  if (!userId) return undefined;
  return db.users.find(user => user.id === userId)?.displayName;
}

function roleLabel(role: RoomRole | 'system') {
  const labels: Record<RoomRole | 'system', string> = {
    seller: 'فروشنده',
    buyer: 'خریدار',
    judge: 'قاضی',
    system: 'سیستم'
  };
  return labels[role];
}

function stageLabel(stage: DealStage) {
  const labels: Record<DealStage, string> = {
    WAITING_PARTNER: 'در انتظار ورود طرف دوم معامله',
    WAITING_SELLER_INFO: 'در انتظار ارسال اطلاعات فروشنده برای قاضی',
    SELLER_INFO_SENT: 'اطلاعات فروشنده ارسال شده و منتظر بررسی قاضی است',
    INFO_REJECTED: 'اطلاعات توسط قاضی رد شده؛ فروشنده باید اصلاح کند',
    INFO_ACCEPTED_WAITING_CARD: 'اطلاعات توسط قاضی تایید شده؛ قاضی باید کارت را ارسال کند',
    CARD_SENT_WAITING_PAYMENT: 'کارت قاضی ارسال شده؛ خریدار باید رسید واریز را ارسال کند',
    BUYER_DEPOSIT_RECEIPT_SENT: 'رسید واریز خریدار ارسال شده؛ منتظر تایید نهایی قاضی',
    FINAL_AMOUNT_APPROVED: 'قاضی مبلغ را نهایی تایید کرده است'
  };
  return labels[stage];
}

function speedLabel(totalCommissionPercent: number) {
  if (totalCommissionPercent >= 15) return 'پیگیری سریع‌تر: حدود ۱ ساعت تا چند ساعت';
  if (totalCommissionPercent >= 10) return 'پیگیری متوسط: چند ساعت تا نصف روز';
  return 'پیگیری عادی: ممکن است تا ۱ روز طول بکشد';
}

function getTotalCommission(room: RoomState) {
  return Number((room.baseCommissionPercent + room.tipPercent).toFixed(2));
}

function getRoomRole(room: RoomState, user: UserRecord): RoomRole {
  if (isJudgeUser(user)) return 'judge';
  if (room.sellerId === user.id) return 'seller';
  if (room.buyerId === user.id) return 'buyer';
  const error = new Error('تو هنوز عضو این روم نیستی. اول با ID روم جوین شو.');
  (error as Error & { status?: number }).status = 403;
  throw error;
}

function canSeeRoom(room: RoomState, user: UserRecord) {
  return isJudgeUser(user) || room.sellerId === user.id || room.buyerId === user.id;
}

function ensureRole(role: RoomRole, expected: RoomRole) {
  if (role !== expected) {
    const error = new Error(`فقط ${roleLabel(expected)} اجازه انجام این عملیات را دارد.`);
    (error as Error & { status?: number }).status = 403;
    throw error;
  }
}

function addMessage(room: RoomState, role: RoomRole | 'system', kind: ChatMessageKind, text: string, attachment?: MessageAttachment) {
  room.messages.push({ id: randomUUID(), role, kind, text, createdAt: nowIso(), attachment });
  room.updatedAt = nowIso();
}

function addJudgeNotification(room: RoomState, text: string) {
  room.notifications.push({ id: randomUUID(), roomId: room.roomId, text, createdAt: nowIso(), read: false });
  room.updatedAt = nowIso();
}

function emitRoomChanged(roomId: string) {
  io.to(roomId).emit('room:changed', { roomId, changedAt: nowIso() });
  io.emit('rooms:changed', { changedAt: nowIso() });
}

function makeRoomId() {
  let roomId = '';
  do {
    roomId = `HAT-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  } while (db.rooms.some(room => room.roomId === roomId));
  return roomId;
}

function updateStageAfterJoin(room: RoomState) {
  if (room.sellerId && room.buyerId && room.stage === 'WAITING_PARTNER') {
    room.stage = 'WAITING_SELLER_INFO';
    addMessage(room, 'system', 'system', 'هر دو طرف معامله وارد روم شدند. فروشنده باید اطلاعات فروش را برای قاضی ارسال کند.');
  }
}

function sanitizeMessageForRole(message: ChatMessage, role: RoomRole): ChatMessage {
  if (!message.attachment) return message;
  if (!message.attachment.visibleToJudgeOnly || role === 'judge') return message;
  const { attachment: _attachment, ...rest } = message;
  return {
    ...rest,
    text: message.kind === 'receipt'
      ? 'خریدار رسید واریز را ارسال کرد. عکس رسید فقط برای قاضی قابل مشاهده است.'
      : 'مدرک ارسال شد. فایل فقط برای قاضی قابل مشاهده است.'
  };
}

function fileToAttachment(file: UploadedFileRecord, roomId: string, role: RoomRole, visibleToJudgeOnly = true): MessageAttachment {
  return {
    id: file.id,
    originalName: file.originalName,
    mimeType: file.mimeType,
    size: file.size,
    visibleToJudgeOnly,
    downloadUrl: !visibleToJudgeOnly || role === 'judge' ? `/api/rooms/${roomId}/files/${file.id}` : undefined
  };
}

function publicSellerInfo(room: RoomState, role: RoomRole) {
  if (!room.sellerInfo || (role !== 'judge' && role !== 'seller')) return undefined;
  return {
    id: room.sellerInfo.id,
    title: room.sellerInfo.title,
    price: room.sellerInfo.price,
    accountUsername: room.sellerInfo.accountUsername,
    description: room.sellerInfo.description,
    extraNotes: room.sellerInfo.extraNotes,
    sentAt: room.sellerInfo.sentAt,
    review: room.sellerInfo.review,
    files: room.sellerInfo.files.map(file => ({
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
      downloadUrl: role === 'judge' ? `/api/rooms/${room.roomId}/files/${file.id}` : undefined
    }))
  };
}

function publicPaymentReport(room: RoomState, role: RoomRole) {
  if (!room.paymentReport) return undefined;
  return {
    trackingCode: room.paymentReport.trackingCode,
    paidAmount: room.paymentReport.paidAmount,
    depositDate: room.paymentReport.depositDate,
    note: room.paymentReport.note,
    reportedAt: room.paymentReport.reportedAt,
    receipt: fileToAttachment(room.paymentReport.receipt, room.roomId, role, true)
  };
}

function publicRoom(room: RoomState, user: UserRecord) {
  const role = getRoomRole(room, user);
  const totalCommissionPercent = getTotalCommission(room);
  return {
    roomId: room.roomId,
    title: room.title,
    myRole: role,
    stage: room.stage,
    stageLabel: stageLabel(room.stage),
    messages: room.messages.map(message => sanitizeMessageForRole(message, role)),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    sellerName: userName(room.sellerId),
    buyerName: userName(room.buyerId),
    baseCommissionPercent: room.baseCommissionPercent,
    tipPercent: room.tipPercent,
    totalCommissionPercent,
    speedLabel: speedLabel(totalCommissionPercent),
    sellerInfoStatus: room.sellerInfo
      ? { submitted: true, sentAt: room.sellerInfo.sentAt, review: room.sellerInfo.review }
      : { submitted: false },
    sellerInfo: publicSellerInfo(room, role),
    cardInfo: room.cardInfo,
    paymentReport: publicPaymentReport(room, role),
    finalApproval: room.finalApproval,
    notifications: role === 'judge' ? room.notifications : [],
    unreadJudgeNotifications: role === 'judge' ? room.notifications.filter(item => !item.read).length : 0
  };
}

function roomSummary(room: RoomState, user: UserRecord) {
  let myRole: RoomRole | undefined;
  if (isJudgeUser(user)) myRole = 'judge';
  else if (room.sellerId === user.id) myRole = 'seller';
  else if (room.buyerId === user.id) myRole = 'buyer';
  const totalCommissionPercent = getTotalCommission(room);
  return {
    roomId: room.roomId,
    title: room.title,
    stage: room.stage,
    stageLabel: stageLabel(room.stage),
    sellerName: userName(room.sellerId),
    buyerName: userName(room.buyerId),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    baseCommissionPercent: room.baseCommissionPercent,
    tipPercent: room.tipPercent,
    totalCommissionPercent,
    speedLabel: speedLabel(totalCommissionPercent),
    unreadJudgeNotifications: isJudgeUser(user) ? room.notifications.filter(item => !item.read).length : 0,
    myRole
  };
}

function systemStats(user: UserRecord) {
  const visibleRooms = db.rooms.filter(room => canSeeRoom(room, user));
  return {
    roomsCount: visibleRooms.length,
    waitingJudgeCount: visibleRooms.filter(room => ['SELLER_INFO_SENT', 'BUYER_DEPOSIT_RECEIPT_SENT'].includes(room.stage)).length,
    activeRoomsCount: visibleRooms.filter(room => !room.closedAt && room.stage !== 'FINAL_AMOUNT_APPROVED').length,
    finalApprovedCount: visibleRooms.filter(room => room.stage === 'FINAL_AMOUNT_APPROVED').length,
    unreadJudgeNotifications: isJudgeUser(user)
      ? visibleRooms.reduce((sum, room) => sum + room.notifications.filter(item => !item.read).length, 0)
      : 0
  };
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safeOriginalName = file.originalname.replace(/[^a-zA-Z0-9._\-آ-ی ]/g, '_');
    cb(null, `${Date.now()}-${randomUUID()}-${safeOriginalName}`);
  }
});

const upload = multer({
  storage,
  limits: { files: 10, fileSize: 25 * 1024 * 1024 }
});

ensureDefaultJudgeUsers();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: true,
    credentials: true
  }
});

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'hat-judge-production-flow', dbFile: DB_FILE, time: nowIso() });
});

app.get('/api/auth/me', (req, res) => {
  const user = optionalUser(req);
  res.json({ user: user ? publicUser(user) : null });
});

app.post('/api/auth/signup', (req, res) => {
  const displayName = String(req.body.displayName || '').trim();
  const username = String(req.body.username || '').trim().toLowerCase();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '').trim();
  const accountType: AccountType = 'user';

  if (!displayName || !username || !email || !password) {
    res.status(400).json({ message: 'نام، ایمیل، نام کاربری و رمز عبور الزامی است.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ message: 'فرمت ایمیل معتبر نیست.' });
    return;
  }
  if (username.length < 3 || password.length < 4) {
    res.status(400).json({ message: 'نام کاربری حداقل ۳ کاراکتر و رمز عبور حداقل ۴ کاراکتر باشد.' });
    return;
  }
  if (getUserByUsername(username)) {
    res.status(409).json({ message: 'این نام کاربری قبلاً ثبت شده است.' });
    return;
  }
  if (db.users.some(item => item.email && item.email.toLowerCase() === email)) {
    res.status(409).json({ message: 'این ایمیل قبلاً ثبت شده است.' });
    return;
  }
  const user: UserRecord = {
    id: randomUUID(),
    displayName,
    username,
    email,
    passwordHash: hashPassword(password),
    accountType,
    createdAt: nowIso()
  };
  db.users.push(user);
  saveDb();
  createSession(user.id, res);
  res.json(publicUser(user));
});

app.post('/api/auth/login', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '').trim();
  const user = getUserByUsername(username);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ message: 'نام کاربری یا رمز عبور اشتباه است.' });
    return;
  }
  createSession(user.id, res);
  res.json(publicUser(user));
});

app.post('/api/auth/logout', (req, res) => {
  const sessionId = parseCookies(req)[SESSION_COOKIE];
  if (sessionId) {
    db.sessions = db.sessions.filter(session => session.id !== sessionId);
    saveDb();
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/dashboard/stats', (req, res, next) => {
  try {
    const user = requireUser(req);
    res.json(systemStats(user));
  } catch (error) {
    next(error);
  }
});

app.get('/api/rooms', (req, res, next) => {
  try {
    const user = requireUser(req);
    const visibleRooms = db.rooms.filter(room => canSeeRoom(room, user));
    res.json(visibleRooms.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(room => roomSummary(room, user)));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms', (req, res, next) => {
  try {
    const user = requireUser(req);
    if (isJudgeUser(user)) {
      res.status(403).json({ message: 'قاضی روم معامله نمی‌سازد؛ فروشنده یا خریدار باید روم را ایجاد کند.' });
      return;
    }
    const creatorRole: RoomRole = req.body.creatorRole === 'buyer' ? 'buyer' : 'seller';
    const baseCommissionPercent = Number(req.body.baseCommissionPercent);
    if (![5, 10, 15].includes(baseCommissionPercent)) {
      res.status(400).json({ message: 'کمیسیون باید یکی از ۵، ۱۰ یا ۱۵ درصد باشد.' });
      return;
    }
    const title = String(req.body.title || '').trim() || 'معامله جدید';
    const roomId = makeRoomId();
    const room: RoomState = {
      roomId,
      title,
      stage: 'WAITING_PARTNER',
      sellerId: creatorRole === 'seller' ? user.id : undefined,
      buyerId: creatorRole === 'buyer' ? user.id : undefined,
      baseCommissionPercent: baseCommissionPercent as 5 | 10 | 15,
      tipPercent: 0,
      messages: [],
      notifications: [],
      createdAt: nowIso(),
      updatedAt: nowIso()
    };
    addMessage(room, 'system', 'system', `روم ${roomId} ساخته شد. سازنده نقش ${roleLabel(creatorRole)} را دارد. طرف دوم باید با ID روم وارد شود.`);
    addMessage(room, 'system', 'commission', `کمیسیون پایه قاضی ${baseCommissionPercent}% انتخاب شد. ${speedLabel(baseCommissionPercent)}`);
    db.rooms.push(room);
    saveDb();
    emitRoomChanged(roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/join', (req, res, next) => {
  try {
    const user = requireUser(req);
    if (isJudgeUser(user)) {
      res.status(403).json({ message: 'حساب قاضی برای مدیریت روم‌هاست، نه جوین به عنوان خریدار/فروشنده.' });
      return;
    }
    const room = getRoom(req.params.roomId);
    if (room.sellerId === user.id || room.buyerId === user.id) {
      res.json(publicRoom(room, user));
      return;
    }
    if (!room.sellerId) {
      room.sellerId = user.id;
      addMessage(room, 'system', 'system', `${user.displayName} به عنوان فروشنده وارد روم شد.`);
    } else if (!room.buyerId) {
      room.buyerId = user.id;
      addMessage(room, 'system', 'system', `${user.displayName} به عنوان خریدار وارد روم شد.`);
    } else {
      res.status(409).json({ message: 'این روم خریدار و فروشنده دارد و ظرفیت طرفین پر است.' });
      return;
    }
    updateStageAfterJoin(room);
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.get('/api/rooms/:roomId', (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/seller-info', upload.array('files', 10), (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    ensureRole(role, 'seller');
    if (!['WAITING_SELLER_INFO', 'INFO_REJECTED'].includes(room.stage)) {
      res.status(409).json({ message: 'در این مرحله فروشنده نمی‌تواند اطلاعات جدید ارسال کند.' });
      return;
    }

    const title = String(req.body.title || '').trim();
    const price = String(req.body.price || '').trim();
    const accountUsername = String(req.body.accountUsername || '').trim();
    const description = String(req.body.description || '').trim();
    const extraNotes = String(req.body.extraNotes || '').trim();
    const missing: string[] = [];
    if (!title) missing.push('عنوان');
    if (!price) missing.push('قیمت توافقی');
    if (!accountUsername) missing.push('آیدی/یوزرنیم');
    if (!description) missing.push('توضیحات کامل');
    if (missing.length) {
      res.status(400).json({ message: `این فیلدها الزامی هستند: ${missing.join('، ')}` });
      return;
    }

    const files = (req.files as Express.Multer.File[] | undefined) || [];
    const uploadedFiles: UploadedFileRecord[] = files.map(file => ({
      id: randomUUID(),
      originalName: file.originalname,
      storedName: file.filename,
      mimeType: file.mimetype,
      size: file.size,
      path: file.path,
      uploadedAt: nowIso()
    }));

    room.sellerInfo = {
      id: room.sellerInfo?.id || randomUUID(),
      title,
      price,
      accountUsername,
      description,
      extraNotes,
      sentAt: nowIso(),
      files: uploadedFiles.length ? [...(room.sellerInfo?.files || []), ...uploadedFiles] : room.sellerInfo?.files || []
    };
    room.stage = 'SELLER_INFO_SENT';
    addMessage(room, 'seller', 'system', 'فروشنده اطلاعات فروش را برای قاضی ارسال کرد. جزئیات و فایل‌ها فقط برای قاضی قابل مشاهده است.');
    addJudgeNotification(room, `اطلاعات فروشنده در روم ${room.roomId} نیاز به بررسی دارد.`);
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/judge-review', (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    ensureRole(role, 'judge');
    if (!room.sellerInfo || room.stage !== 'SELLER_INFO_SENT') {
      res.status(409).json({ message: 'فعلاً اطلاعاتی برای بررسی قاضی وجود ندارد.' });
      return;
    }
    const decision = req.body.decision === 'accepted' ? 'accepted' : 'rejected';
    const reason = String(req.body.reason || '').trim();
    room.judgeId = user.id;
    room.sellerInfo.review = { decision, reason, reviewedAt: nowIso() };
    if (decision === 'accepted') {
      room.stage = 'INFO_ACCEPTED_WAITING_CARD';
      addMessage(room, 'judge', 'decision', 'قاضی اطلاعات واردشده توسط فروشنده را قبول کرد. مرحله بعد: قاضی باید کارت پرداخت را ارسال کند.');
    } else {
      room.stage = 'INFO_REJECTED';
      addMessage(room, 'judge', 'decision', reason ? `قاضی اطلاعات واردشده را رد کرد. دلیل: ${reason}` : 'قاضی اطلاعات واردشده را رد کرد. فروشنده باید همان اطلاعات را اصلاح و دوباره ارسال کند.');
    }
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/send-card', (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    ensureRole(role, 'judge');
    if (room.stage !== 'INFO_ACCEPTED_WAITING_CARD' && room.stage !== 'CARD_SENT_WAITING_PAYMENT') {
      res.status(409).json({ message: 'کارت فقط بعد از تایید اطلاعات فروشنده قابل ارسال است.' });
      return;
    }
    const holderName = String(req.body.holderName || JUDGE_CARD_DEFAULT.holderName).trim() || JUDGE_CARD_DEFAULT.holderName;
    const cardNumber = String(req.body.cardNumber || JUDGE_CARD_DEFAULT.cardNumber).trim();
    const sheba = String(req.body.sheba || JUDGE_CARD_DEFAULT.sheba).trim();
    const note = String(req.body.note || JUDGE_CARD_DEFAULT.note).trim();
    if (!cardNumber || !holderName) {
      res.status(400).json({ message: 'نام صاحب کارت و شماره کارت الزامی است.' });
      return;
    }
    room.judgeId = user.id;
    room.cardInfo = { holderName, cardNumber, sheba, note, sentAt: nowIso() };
    room.stage = 'CARD_SENT_WAITING_PAYMENT';
    addMessage(room, 'judge', 'card', `کارت قاضی برای پرداخت خریدار ارسال شد.\nنام: ${holderName}\nشماره کارت: ${cardNumber}\nشبا: ${sheba}${note ? `\nتوضیح: ${note}` : ''}`);
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/buyer-payment', upload.single('receipt'), (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    ensureRole(role, 'buyer');
    if (room.stage !== 'CARD_SENT_WAITING_PAYMENT') {
      res.status(409).json({ message: 'خریدار فقط بعد از ارسال کارت توسط قاضی می‌تواند رسید واریز ثبت کند.' });
      return;
    }
    const trackingCode = String(req.body.trackingCode || '').trim();
    const paidAmount = String(req.body.paidAmount || '').trim();
    const depositDate = String(req.body.depositDate || '').trim();
    const note = String(req.body.note || '').trim();
    const missing: string[] = [];
    if (!trackingCode) missing.push('کد پیگیری');
    if (!paidAmount) missing.push('مبلغ واریزی');
    if (!depositDate) missing.push('تاریخ/ساعت واریز');
    if (!req.file) missing.push('عکس رسید واریز');
    if (missing.length) {
      res.status(400).json({ message: `برای ثبت پرداخت این موارد الزامی است: ${missing.join('، ')}` });
      return;
    }
    const receiptFile = req.file;
    if (!receiptFile || !receiptFile.mimetype.startsWith('image/')) {
      res.status(400).json({ message: 'رسید واریز باید عکس باشد.' });
      return;
    }
    const receipt: UploadedFileRecord = {
      id: randomUUID(),
      originalName: receiptFile.originalname,
      storedName: receiptFile.filename,
      mimeType: receiptFile.mimetype,
      size: receiptFile.size,
      path: receiptFile.path,
      uploadedAt: nowIso()
    };
    room.paymentReport = { trackingCode, paidAmount, depositDate, note, reportedAt: nowIso(), receipt };
    room.stage = 'BUYER_DEPOSIT_RECEIPT_SENT';
    addMessage(room, 'buyer', 'receipt', `خریدار رسید واریز را ارسال کرد.\nکد پیگیری: ${trackingCode}\nمبلغ واریزی: ${paidAmount}\nتاریخ/ساعت واریز: ${depositDate}${note ? `\nتوضیح: ${note}` : ''}`, fileToAttachment(receipt, room.roomId, 'judge', true));
    addJudgeNotification(room, `رسید واریز خریدار در روم ${room.roomId} ارسال شد و نیاز به بررسی دارد.`);
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/judge-final-approval', (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    ensureRole(role, 'judge');
    if (room.stage !== 'BUYER_DEPOSIT_RECEIPT_SENT') {
      res.status(409).json({ message: 'تایید نهایی مبلغ فقط بعد از ارسال رسید واریز خریدار ممکن است.' });
      return;
    }
    const finalAmount = String(req.body.finalAmount || '').trim();
    const note = String(req.body.note || '').trim();
    if (!finalAmount) {
      res.status(400).json({ message: 'مبلغ نهایی تاییدشده الزامی است.' });
      return;
    }
    room.judgeId = user.id;
    room.finalApproval = { finalAmount, note, approvedAt: nowIso() };
    room.stage = 'FINAL_AMOUNT_APPROVED';
    room.closedAt = nowIso();
    addMessage(room, 'judge', 'final', `قاضی مبلغ نهایی را تایید کرد.\nمبلغ تاییدشده: ${finalAmount}${note ? `\nتوضیح: ${note}` : ''}`);
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/tip', (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    if (role === 'judge') {
      res.status(403).json({ message: 'شیرینی را خریدار یا فروشنده اضافه می‌کند، نه قاضی.' });
      return;
    }
    const enabled = Boolean(req.body.enabled);
    const percent = enabled ? Math.max(0, Math.min(30, Number(req.body.percent || 0))) : 0;
    if (enabled && percent <= 0) {
      res.status(400).json({ message: 'درصد شیرینی باید بیشتر از صفر باشد.' });
      return;
    }
    room.tipPercent = Number(percent.toFixed(2));
    const total = getTotalCommission(room);
    addMessage(room, role, 'commission', enabled ? `${roleLabel(role)} شیرینی ${room.tipPercent}% اضافه کرد. کمیسیون کل قاضی اکنون ${total}% است. ${speedLabel(total)}` : `${roleLabel(role)} شیرینی را حذف کرد. کمیسیون کل قاضی اکنون ${total}% است.`);
    addJudgeNotification(room, enabled ? `برای روم ${room.roomId} شیرینی ${room.tipPercent}% اضافه شد. کمیسیون کل: ${total}%` : `شیرینی روم ${room.roomId} حذف شد. کمیسیون کل: ${total}%`);
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/messages', (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    const text = String(req.body.text || '').trim();
    if (!text) {
      res.status(400).json({ message: 'متن پیام خالی است.' });
      return;
    }
    addMessage(room, role, role, text.slice(0, 4000));
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.get('/api/rooms/:roomId/files/:fileId', (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    ensureRole(role, 'judge');
    const sellerFile = room.sellerInfo?.files.find(item => item.id === req.params.fileId);
    const receiptFile = room.paymentReport?.receipt.id === req.params.fileId ? room.paymentReport.receipt : undefined;
    const file = sellerFile || receiptFile;
    if (!file || !fs.existsSync(file.path)) {
      res.status(404).json({ message: 'فایل پیدا نشد.' });
      return;
    }
    res.download(file.path, file.originalName);
  } catch (error) {
    next(error);
  }
});

app.post('/api/rooms/:roomId/notifications/read', (req, res, next) => {
  try {
    const user = requireUser(req);
    const room = getRoom(req.params.roomId);
    const role = getRoomRole(room, user);
    ensureRole(role, 'judge');
    room.notifications.forEach(item => { item.read = true; });
    saveDb();
    emitRoomChanged(room.roomId);
    res.json(publicRoom(room, user));
  } catch (error) {
    next(error);
  }
});

app.delete('/api/rooms/:roomId', (req, res, next) => {
  try {
    const user = requireUser(req);
    if (!isJudgeUser(user)) {
      res.status(403).json({ message: 'فقط قاضی می‌تواند روم را حذف کند.' });
      return;
    }
    const roomId = req.params.roomId.trim().toUpperCase();
    const index = db.rooms.findIndex(room => room.roomId === roomId);
    if (index === -1) {
      res.status(404).json({ message: 'روم پیدا نشد.' });
      return;
    }
    db.rooms.splice(index, 1);
    saveDb();
    io.emit('rooms:changed', { changedAt: nowIso() });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

io.on('connection', socket => {
  socket.on('room:join', ({ roomId }: { roomId?: string }) => {
    if (roomId) socket.join(roomId.trim().toUpperCase());
  });
  socket.on('rooms:watch', () => {
    socket.join('rooms');
  });
});

const clientDist = path.resolve(__dirname, '../client');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = err.status || 500;
  res.status(status).json({ message: err.message || 'خطای سرور' });
});

server.listen(PORT, () => {
  console.log(`HAT Judge production flow server is running on http://localhost:${PORT}`);
  console.log(`Database file: ${DB_FILE}`);
});
