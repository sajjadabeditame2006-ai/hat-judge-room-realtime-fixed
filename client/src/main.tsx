import React, { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io, Socket } from 'socket.io-client';
import type { ChatMessage, DashboardStats, DealStage, MessageAttachment, PublicRoom, RoomRole, RoomSummary, UserSession } from './types';
import './styles.css';

const API_BASE = '';
const SOCKET_URL = window.location.origin;

const roleTitles: Record<RoomRole, string> = {
  seller: 'فروشنده',
  buyer: 'خریدار',
  judge: 'قاضی'
};

const stageOrder: DealStage[] = [
  'WAITING_PARTNER',
  'WAITING_SELLER_INFO',
  'SELLER_INFO_SENT',
  'INFO_ACCEPTED_WAITING_CARD',
  'CARD_SENT_WAITING_PAYMENT',
  'BUYER_DEPOSIT_RECEIPT_SENT',
  'FINAL_AMOUNT_APPROVED'
];

const stageTitles: Record<DealStage, string> = {
  WAITING_PARTNER: 'طرف دوم',
  WAITING_SELLER_INFO: 'اطلاعات فروشنده',
  SELLER_INFO_SENT: 'بررسی قاضی',
  INFO_REJECTED: 'رد شد / اصلاح',
  INFO_ACCEPTED_WAITING_CARD: 'ارسال کارت',
  CARD_SENT_WAITING_PAYMENT: 'واریز خریدار',
  BUYER_DEPOSIT_RECEIPT_SENT: 'رسید واریز',
  FINAL_AMOUNT_APPROVED: 'تایید مبلغ'
};

async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${API_BASE}${url}`, {
    ...options,
    credentials: 'include',
    headers
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'خطا در ارتباط با سرور');
  return data as T;
}

async function uploadApi<T>(url: string, form: FormData): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, {
    method: 'POST',
    credentials: 'include',
    body: form
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'خطا در ارسال فایل/فرم');
  return data as T;
}

function fileUrl(url?: string) {
  return url ? `${API_BASE}${url}` : '#';
}

function toLocalTime(value: string) {
  return new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('fa-IR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}


function playNotifySound(fileName: '1.mp3' | '2.mp3' | '3.mp3') {
  const audio = new Audio(`/sounds/${fileName}`);
  audio.volume = 0.75;
  audio.play().catch(() => {
    // مرورگر ممکن است تا قبل از اولین تعامل کاربر اجازه پخش صدا ندهد.
  });
}

function showInlineError(setter: (value: string) => void, err: unknown, fallback: string) {
  setter(err instanceof Error ? err.message : fallback);
}

function roleClass(role: RoomRole | 'system') {
  if (role === 'judge') return 'msg-judge';
  if (role === 'seller') return 'msg-seller';
  if (role === 'buyer') return 'msg-buyer';
  return 'msg-system';
}

function App() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserSession | null>(null);

  useEffect(() => {
    api<{ user: UserSession | null }>('/api/auth/me')
      .then(data => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="full-loading">در حال آماده‌سازی قاضی کلاه...</div>;
  if (!user) return <AuthScreen onAuthenticated={setUser} />;
  return <Workspace user={user} onLogout={() => setUser(null)} />;
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: UserSession) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      const payload = {
        displayName: String(form.get('displayName') || ''),
        email: String(form.get('email') || ''),
        username: String(form.get('username') || ''),
        password: String(form.get('password') || '')
      };
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const user = await api<UserSession>(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطای ورود');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="brand-block">
          <span>HAT JUDGE</span>
          <h1>ورود امن به اتاق معامله</h1>
          <p>حساب کاربری بساز، روم ایجاد کن، طرف مقابل با ID روم جوین شود و قاضی‌های پیش‌فرض معامله را مدیریت کنند.</p>
        </div>
        <div className="auth-tabs">
          <button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>ورود</button>
          <button className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>ثبت‌نام</button>
        </div>
        {mode === 'login' && (
          <div className="secure-note">برای ورود قاضی فقط حساب‌های داخلی تعریف‌شده روی سرور مجاز هستند. کاربران عادی نمی‌توانند قاضی بسازند.</div>
        )}
        {error && <div className="error-box">{error}</div>}
        <form className="stack-form" onSubmit={submit}>
          {mode === 'signup' && (
            <>
              <label>
                نام نمایشی
                <input name="displayName" required placeholder="مثلاً سجاد عابدی" />
              </label>
              <label>
                ایمیل
                <input name="email" type="email" required autoComplete="email" placeholder="مثلاً sajjad@example.com" />
              </label>
            </>
          )}
          <label>
            نام کاربری
            <input name="username" required autoComplete="username" placeholder="نام کاربری" />
          </label>
          <label>
            رمز عبور
            <input name="password" type="password" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="رمز عبور" />
          </label>
          {mode === 'signup' && (
            <div className="notice">
              ثبت‌نام فقط برای خریدار/فروشنده است. نقش قاضی قابل ساخت نیست و فقط دو حساب پیش‌فرض قاضی به آن دسترسی دارند.
            </div>
          )}
          <button className="primary-button" disabled={busy}>{busy ? 'در حال پردازش...' : mode === 'login' ? 'ورود' : 'ساخت حساب'}</button>
        </form>
      </section>
    </main>
  );
}

function Workspace({ user, onLogout }: { user: UserSession; onLogout: () => void }) {
  return user.accountType === 'judge'
    ? <JudgeWorkspace user={user} onLogout={onLogout} />
    : <UserWorkspace user={user} onLogout={onLogout} />;
}

function UserWorkspace({ user, onLogout }: { user: UserSession; onLogout: () => void }) {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [activeRoomId, setActiveRoomId] = useState('');
  const [room, setRoom] = useState<PublicRoom | null>(null);
  const [dashboardOpen, setDashboardOpen] = useState(true);
  const [detailOpen, setDetailOpen] = useState(true);
  const [error, setError] = useState('');
  const socketRef = useRef<Socket | null>(null);
  const activeRoomIdRef = useRef(activeRoomId);
  const lastStageRef = useRef<Record<string, DealStage>>({});
  const lastMessageCountRef = useRef<Record<string, number>>({});

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  const loadStats = async () => {
    try {
      const data = await api<DashboardStats>('/api/dashboard/stats');
      setStats(data);
    } catch {
      setStats(null);
    }
  };

  const loadRooms = async () => {
    try {
      const data = await api<RoomSummary[]>('/api/rooms');
      setRooms(data);
      if (!activeRoomIdRef.current && data[0]) {
        setActiveRoomId(data[0].roomId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت روم‌ها');
    }
  };

  const loadRoom = async (roomId = activeRoomIdRef.current) => {
    if (!roomId) {
      setRoom(null);
      return;
    }
    try {
      const data = await api<PublicRoom>(`/api/rooms/${encodeURIComponent(roomId)}`);
      const lastStage = lastStageRef.current[data.roomId];
      const lastCount = lastMessageCountRef.current[data.roomId];
      if (lastStage && lastStage !== data.stage) playNotifySound('2.mp3');
      if (typeof lastCount === 'number' && data.messages.length > lastCount) playNotifySound('3.mp3');
      lastStageRef.current[data.roomId] = data.stage;
      lastMessageCountRef.current[data.roomId] = data.messages.length;
      setRoom(data);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت روم');
      setRoom(null);
    }
  };

  const refreshAll = async () => {
    await Promise.all([loadRooms(), loadStats()]);
    await loadRoom();
  };

  useEffect(() => {
    const socket = io(SOCKET_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.emit('rooms:watch');
    socket.on('rooms:changed', () => {
      loadRooms();
      loadStats();
    });
    socket.on('room:changed', ({ roomId }: { roomId: string }) => {
      loadRooms();
      loadStats();
      if (roomId === activeRoomIdRef.current) loadRoom(roomId);
    });
    return () => socket.disconnect();
  }, []);

  useEffect(() => {
    loadRooms();
    loadStats();
  }, [user.id]);

  useEffect(() => {
    if (activeRoomId) {
      socketRef.current?.emit('room:join', { roomId: activeRoomId });
      loadRoom(activeRoomId);
    } else {
      setRoom(null);
    }
  }, [activeRoomId]);

  const logout = async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
    onLogout();
  };

  return (
    <main className={`app-shell ${dashboardOpen ? 'dashboard-open' : 'dashboard-closed'} ${detailOpen ? 'detail-open' : 'detail-closed'}`}>
      {dashboardOpen ? (
        <DashboardPanel
          user={user}
          rooms={rooms}
          stats={stats}
          activeRoomId={activeRoomId}
          onSelect={setActiveRoomId}
          onClose={() => setDashboardOpen(false)}
          onLogout={logout}
          onChanged={(roomId?: string) => {
            if (roomId) setActiveRoomId(roomId);
            refreshAll();
          }}
        />
      ) : (
        <button className="floating-open dashboard-floating" onClick={() => setDashboardOpen(true)}>داشبورد</button>
      )}

      <section className="room-canvas">
        {error && <div className="error-box floating-error">{error}</div>}
        <RoomTopBar
          room={room}
          dashboardOpen={dashboardOpen}
          detailOpen={detailOpen}
          onOpenDashboard={() => setDashboardOpen(true)}
          onToggleDetail={() => setDetailOpen(value => !value)}
        />
        {!room && <EmptyRoom user={user} />}
        {room && <ChatBox room={room} user={user} onUpdated={refreshAll} />}
      </section>

      {room && detailOpen ? (
        <DetailPanel room={room} user={user} onClose={() => setDetailOpen(false)} onUpdated={refreshAll} />
      ) : room ? (
        <button className="floating-open detail-floating" onClick={() => setDetailOpen(true)}>جزئیات</button>
      ) : null}
    </main>
  );
}


function JudgeWorkspace({ user, onLogout }: { user: UserSession; onLogout: () => void }) {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [activeRoomId, setActiveRoomId] = useState('');
  const [room, setRoom] = useState<PublicRoom | null>(null);
  const [error, setError] = useState('');
  const firstRoomsLoad = useRef(true);
  const roomsCountRef = useRef(0);
  const lastStageRef = useRef<Record<string, DealStage>>({});
  const lastMessageCountRef = useRef<Record<string, number>>({});
  const activeRoomIdRef = useRef('');
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => { activeRoomIdRef.current = activeRoomId; }, [activeRoomId]);

  const loadStats = async () => {
    try { setStats(await api<DashboardStats>('/api/dashboard/stats')); }
    catch (err) { showInlineError(setError, err, 'خطا در دریافت آمار قاضی'); }
  };

  const loadRooms = async () => {
    try {
      const data = await api<RoomSummary[]>('/api/rooms');
      if (!firstRoomsLoad.current && data.length > roomsCountRef.current) playNotifySound('1.mp3');
      firstRoomsLoad.current = false;
      roomsCountRef.current = data.length;
      setRooms(data);
      if (!activeRoomIdRef.current && data[0]) setActiveRoomId(data[0].roomId);
      if (activeRoomIdRef.current && !data.some(item => item.roomId === activeRoomIdRef.current)) setActiveRoomId(data[0]?.roomId || '');
    } catch (err) {
      showInlineError(setError, err, 'خطا در دریافت روم‌ها');
    }
  };

  const loadRoom = async (roomId = activeRoomIdRef.current) => {
    if (!roomId) { setRoom(null); return; }
    try {
      const data = await api<PublicRoom>(`/api/rooms/${encodeURIComponent(roomId)}`);
      const lastStage = lastStageRef.current[data.roomId];
      const lastCount = lastMessageCountRef.current[data.roomId];
      if (lastStage && lastStage !== data.stage) playNotifySound('2.mp3');
      if (typeof lastCount === 'number' && data.messages.length > lastCount) playNotifySound('3.mp3');
      lastStageRef.current[data.roomId] = data.stage;
      lastMessageCountRef.current[data.roomId] = data.messages.length;
      setRoom(data);
      setError('');
    } catch (err) {
      showInlineError(setError, err, 'خطا در دریافت روم');
      setRoom(null);
    }
  };

  const refreshAll = async () => {
    await Promise.all([loadRooms(), loadStats()]);
    await loadRoom();
  };

  useEffect(() => {
    const socket = io(SOCKET_URL, { withCredentials: true, transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.emit('rooms:watch');
    socket.on('rooms:changed', () => { loadRooms(); loadStats(); });
    socket.on('room:changed', ({ roomId }: { roomId: string }) => {
      loadRooms();
      loadStats();
      if (roomId === activeRoomIdRef.current) loadRoom(roomId);
    });
    return () => socket.disconnect();
  }, []);

  useEffect(() => { loadRooms(); loadStats(); }, [user.id]);
  useEffect(() => {
    if (activeRoomId) {
      socketRef.current?.emit('room:join', { roomId: activeRoomId });
      loadRoom(activeRoomId);
    } else setRoom(null);
  }, [activeRoomId]);

  const logout = async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
    onLogout();
  };

  return (
    <main className="judge-page">
      <header className="main-header">
        <div>
          <b>HAT JUDGE</b>
          <span>داشبورد اختصاصی قاضی</span>
        </div>
        <div className="header-actions">
          <span>{user.displayName}</span>
          <button onClick={logout}>خروج</button>
        </div>
      </header>
      {error && <div className="page-error">{error}</div>}
      <section className="judge-dashboard-grid">
        <aside className="judge-rooms-panel">
          <StatsGrid stats={stats} isJudge />
          <div className="judge-sound-note">
            <b>صداهای نوتیفای</b>
            <span>فایل‌ها را در مسیر <code>client/public/sounds</code> بگذار: <code>1.mp3</code> روم جدید، <code>2.mp3</code> تغییر مرحله، <code>3.mp3</code> پیام جدید.</span>
          </div>
          <RoomList rooms={rooms} activeRoomId={activeRoomId} onSelect={setActiveRoomId} user={user} onChanged={refreshAll} />
        </aside>
        <section className="judge-main">
          {!room ? (
            <div className="empty-state standalone"><h2>رومی انتخاب نشده است</h2><p>از لیست سمت راست یک روم را برای کنترل کامل انتخاب کن.</p></div>
          ) : (
            <div className="judge-room-control">
              <div className="judge-room-head">
                <div>
                  <h1>{room.title}</h1>
                  <p>{room.roomId} · {room.stageLabel}</p>
                </div>
                <button onClick={refreshAll}>به‌روزرسانی</button>
              </div>
              <div className="judge-control-grid">
                <div className="judge-control-column">
                  <RoomStatus room={room} />
                  <JudgePanel room={room} onUpdated={refreshAll} />
                  <NotificationsBox room={room} onUpdated={refreshAll} />
                </div>
                <div className="judge-chat-column">
                  <ChatBox room={room} user={user} onUpdated={refreshAll} />
                </div>
              </div>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

function DashboardPanel({ user, rooms, stats, activeRoomId, onSelect, onClose, onLogout, onChanged }: {
  user: UserSession;
  rooms: RoomSummary[];
  stats: DashboardStats | null;
  activeRoomId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  onLogout: () => void;
  onChanged: (roomId?: string) => void;
}) {
  return (
    <aside className="dashboard-panel">
      <div className="panel-top">
        <div>
          <b>HAT JUDGE</b>
          <span>داشبورد {user.accountType === 'judge' ? 'قاضی' : 'کاربر'}</span>
        </div>
        <button className="icon-button" onClick={onClose}>×</button>
      </div>
      <div className="user-card">
        <div className="avatar">{user.displayName.slice(0, 1)}</div>
        <div>
          <b>{user.displayName}</b>
          <span>{user.accountType === 'judge' ? 'قاضی / مدیر روم‌ها' : 'خریدار یا فروشنده'}</span>
        </div>
      </div>
      <StatsGrid stats={stats} isJudge={user.accountType === 'judge'} />
      {user.accountType === 'user' && <CreateJoinPanel onChanged={onChanged} />}
      {user.accountType === 'judge' && <JudgeNoticeBox stats={stats} />}
      <RoomList rooms={rooms} activeRoomId={activeRoomId} onSelect={onSelect} user={user} onChanged={onChanged} />
      <button className="logout-button" onClick={onLogout}>خروج</button>
    </aside>
  );
}

function StatsGrid({ stats, isJudge }: { stats: DashboardStats | null; isJudge: boolean }) {
  return (
    <div className="stats-grid">
      <div><b>{stats?.roomsCount ?? 0}</b><span>کل روم‌ها</span></div>
      <div><b>{stats?.activeRoomsCount ?? 0}</b><span>فعال</span></div>
      <div><b>{stats?.waitingJudgeCount ?? 0}</b><span>نیازمند بررسی</span></div>
      <div><b>{isJudge ? stats?.unreadJudgeNotifications ?? 0 : stats?.finalApprovedCount ?? 0}</b><span>{isJudge ? 'نوتیفای' : 'تایید شده'}</span></div>
    </div>
  );
}

function JudgeNoticeBox({ stats }: { stats: DashboardStats | null }) {
  return (
    <div className="judge-note-card">
      <b>پنل قاضی</b>
      <p>همه روم‌ها، رسیدهای واریز، مدارک فروشنده و نوتیفای شیرینی در همین داشبورد دیده می‌شود.</p>
      {(stats?.unreadJudgeNotifications || 0) > 0 && <em>{stats?.unreadJudgeNotifications} نوتیفای خوانده‌نشده</em>}
    </div>
  );
}

function CreateJoinPanel({ onChanged }: { onChanged: (roomId?: string) => void }) {
  const [title, setTitle] = useState('');
  const [creatorRole, setCreatorRole] = useState<RoomRole>('seller');
  const [commission, setCommission] = useState(10);
  const [joinId, setJoinId] = useState('');
  const [busy, setBusy] = useState(false);

  const createRoom = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const room = await api<PublicRoom>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({ title, creatorRole, baseCommissionPercent: commission })
      });
      setTitle('');
      onChanged(room.roomId);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'ساخت روم انجام نشد');
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async (event: FormEvent) => {
    event.preventDefault();
    if (!joinId.trim()) return;
    setBusy(true);
    try {
      const room = await api<PublicRoom>(`/api/rooms/${encodeURIComponent(joinId.trim().toUpperCase())}/join`, { method: 'POST' });
      setJoinId('');
      onChanged(room.roomId);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'جوین انجام نشد');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="create-join-box">
      <form onSubmit={createRoom} className="mini-form">
        <h3>ایجاد روم</h3>
        <input value={title} onChange={event => setTitle(event.target.value)} placeholder="عنوان معامله" />
        <div className="segmented">
          <button type="button" className={creatorRole === 'seller' ? 'active' : ''} onClick={() => setCreatorRole('seller')}>من فروشنده‌ام</button>
          <button type="button" className={creatorRole === 'buyer' ? 'active' : ''} onClick={() => setCreatorRole('buyer')}>من خریدارم</button>
        </div>
        <label>
          کمیسیون قاضی
          <select value={commission} onChange={event => setCommission(Number(event.target.value))}>
            <option value={5}>۵٪، پیگیری عادی</option>
            <option value={10}>۱۰٪، پیگیری متوسط</option>
            <option value={15}>۱۵٪، پیگیری سریع‌تر</option>
          </select>
        </label>
        <button disabled={busy} className="primary-button">ساخت روم</button>
      </form>
      <form onSubmit={joinRoom} className="mini-form join-form">
        <h3>جوین با ID روم</h3>
        <input value={joinId} onChange={event => setJoinId(event.target.value)} placeholder="مثلاً HAT-ABC123" />
        <button disabled={busy}>جوین شدن</button>
      </form>
    </div>
  );
}

function RoomList({ rooms, activeRoomId, onSelect, user, onChanged }: { rooms: RoomSummary[]; activeRoomId: string; onSelect: (id: string) => void; user: UserSession; onChanged: () => void }) {
  const deleteRoom = async (roomId: string) => {
    if (!window.confirm('این روم حذف شود؟')) return;
    try {
      await api(`/api/rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' });
      onChanged();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'حذف انجام نشد');
    }
  };

  return (
    <div className="room-list">
      <h3>{user.accountType === 'judge' ? 'مدیریت روم‌ها' : 'روم‌های من'}</h3>
      {rooms.length === 0 && <p className="muted">هنوز رومی وجود ندارد.</p>}
      {rooms.map(room => (
        <button key={room.roomId} className={`room-item ${room.roomId === activeRoomId ? 'active' : ''}`} onClick={() => onSelect(room.roomId)}>
          <span className="room-title-line"><b>{room.title}</b><em>{room.roomId}</em></span>
          <small>{room.stageLabel}</small>
          <small>{room.sellerName || 'بدون فروشنده'} / {room.buyerName || 'بدون خریدار'}</small>
          <span className="room-meta-line"><i>کمیسیون {room.totalCommissionPercent}%</i>{room.unreadJudgeNotifications > 0 && <mark>{room.unreadJudgeNotifications}</mark>}</span>
          {user.accountType === 'judge' && <span className="tiny-danger" onClick={(event) => { event.stopPropagation(); deleteRoom(room.roomId); }}>حذف</span>}
        </button>
      ))}
    </div>
  );
}

function RoomTopBar({ room, dashboardOpen, detailOpen, onOpenDashboard, onToggleDetail }: { room: PublicRoom | null; dashboardOpen: boolean; detailOpen: boolean; onOpenDashboard: () => void; onToggleDetail: () => void }) {
  return (
    <div className="room-topbar">
      {!dashboardOpen && <button onClick={onOpenDashboard}>باز کردن داشبورد</button>}
      <div className="topbar-title">
        <b>{room ? room.title : 'روم انتخاب نشده'}</b>
        {room && <span>{room.roomId} · نقش شما: {roleTitles[room.myRole]}</span>}
      </div>
      {room && <button onClick={onToggleDetail}>{detailOpen ? 'بستن جزئیات' : 'باز کردن جزئیات'}</button>}
    </div>
  );
}

function EmptyRoom({ user }: { user: UserSession }) {
  return (
    <div className="empty-state">
      <h2>رومی انتخاب نشده است</h2>
      {user.accountType === 'judge' ? (
        <p>وقتی کاربرها روم بسازند، از داشبورد سمت راست/چپ انتخاب کن و وارد مدیریت شو.</p>
      ) : (
        <p>از داشبورد یک روم بساز یا با ID روم طرف مقابل جوین شو.</p>
      )}
    </div>
  );
}

function ChatBox({ room, user, onUpdated }: { room: PublicRoom; user: UserSession; onUpdated: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const messagesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = messagesRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [room.messages.length, room.stage]);

  const send = async () => {
    const finalText = text.trim();
    if (!finalText) return;
    setBusy(true);
    try {
      await api<PublicRoom>(`/api/rooms/${room.roomId}/messages`, { method: 'POST', body: JSON.stringify({ text: finalText }) });
      setText('');
      onUpdated();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'پیام ارسال نشد');
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div className="chat-shell">
      <SellerInlineForm room={room} onUpdated={onUpdated} />
      <BuyerPaymentInlineForm room={room} onUpdated={onUpdated} />
      <div className="chat-messages" ref={messagesRef}>
        {room.messages.map(message => <MessageBubble key={message.id} message={message} room={room} />)}
      </div>
      <div className="composer">
        <textarea
          value={text}
          onChange={event => setText(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="پیام چندخطی بنویس... Enter ارسال، Shift+Enter خط جدید"
          rows={2}
        />
        <button disabled={busy || !text.trim()} onClick={send}>ارسال</button>
      </div>
    </div>
  );
}

function MessageBubble({ message, room }: { message: ChatMessage; room: PublicRoom }) {
  return (
    <div className={`message ${roleClass(message.role)}`}>
      <div className="message-meta">
        <b>{message.role === 'system' ? 'سیستم' : roleTitles[message.role]}</b>
        <span>{toLocalTime(message.createdAt)}</span>
      </div>
      <p>{message.text}</p>
      {message.attachment && <AttachmentBox attachment={message.attachment} room={room} />}
    </div>
  );
}

function AttachmentBox({ attachment, room }: { attachment: MessageAttachment; room: PublicRoom }) {
  if (!attachment.downloadUrl) {
    return <small className="hidden-file">فایل محرمانه است و فقط قاضی می‌تواند آن را ببیند.</small>;
  }
  const href = fileUrl(attachment.downloadUrl);
  const isImage = attachment.mimeType.startsWith('image/');
  return (
    <a className="attachment-box" href={href} target="_blank" rel="noreferrer">
      {isImage && room.myRole === 'judge' ? <img src={href} alt={attachment.originalName} /> : <span>فایل</span>}
      <b>{attachment.originalName}</b>
      <small>{formatBytes(attachment.size)}</small>
    </a>
  );
}

function SellerInlineForm({ room, onUpdated }: { room: PublicRoom; onUpdated: () => void }) {
  const [busy, setBusy] = useState(false);
  const canSend = room.myRole === 'seller' && (room.stage === 'WAITING_SELLER_INFO' || room.stage === 'INFO_REJECTED');
  const info = room.sellerInfo;

  if (room.myRole !== 'seller') return null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await uploadApi<PublicRoom>(`/api/rooms/${room.roomId}/seller-info`, form);
      onUpdated();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'اطلاعات ارسال نشد');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-card seller-inline">
      <div className="inline-card-head">
        <div>
          <h2>اطلاعات فروشنده</h2>
          <p>این فرم داخل چت است. فایل اختیاری است و فقط قاضی می‌بیند.</p>
        </div>
        <span>{canSend ? 'آماده ارسال' : 'قفل مرحله'}</span>
      </div>
      {room.stage === 'INFO_REJECTED' && <div className="notice danger">قاضی رد کرده است؛ اطلاعات قبلی پاک نشده و می‌توانی اصلاح کنی.</div>}
      {!canSend && <div className="notice">در این مرحله امکان ارسال/ویرایش اطلاعات فروشنده وجود ندارد.</div>}
      {canSend && (
        <form className="seller-grid-form" onSubmit={submit}>
          <label>عنوان<input name="title" required defaultValue={info?.title || ''} placeholder="مثلاً اکانت بازی" /></label>
          <label>قیمت توافقی<input name="price" required defaultValue={info?.price || ''} placeholder="مثلاً 2,500,000 تومان" /></label>
          <label>آیدی/یوزرنیم<input name="accountUsername" required defaultValue={info?.accountUsername || ''} placeholder="ID یا username" /></label>
          <label className="full-span">توضیحات کامل<textarea name="description" required rows={4} defaultValue={info?.description || ''} /></label>
          <label className="full-span">نکته اضافه<textarea name="extraNotes" rows={2} defaultValue={info?.extraNotes || ''} /></label>
          <label className="file-box full-span">فایل مدرک، اختیاری<input name="files" type="file" multiple /><small>فایل‌های قبلی بعد از رد شدن قاضی حذف نمی‌شوند.</small></label>
          <button className="primary-button" disabled={busy}>{busy ? 'در حال ارسال...' : 'اطلاعات ارسال شد'}</button>
        </form>
      )}
    </div>
  );
}

function BuyerPaymentInlineForm({ room, onUpdated }: { room: PublicRoom; onUpdated: () => void }) {
  const [busy, setBusy] = useState(false);
  if (room.myRole !== 'buyer' || room.stage !== 'CARD_SENT_WAITING_PAYMENT') return null;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await uploadApi<PublicRoom>(`/api/rooms/${room.roomId}/buyer-payment`, form);
      onUpdated();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'رسید واریز ثبت نشد');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-card payment-inline">
      <div className="inline-card-head">
        <div>
          <h2>ثبت رسید واریز خریدار</h2>
          <p>عکس رسید واریز اجباری است و فقط قاضی می‌تواند تصویر را باز کند.</p>
        </div>
        <span>خریدار</span>
      </div>
      <form className="seller-grid-form" onSubmit={submit}>
        <label>کد پیگیری<input name="trackingCode" required /></label>
        <label>مبلغ واریزی<input name="paidAmount" required /></label>
        <label>تاریخ/ساعت واریز<input name="depositDate" required placeholder="مثلاً ۱۴۰۵/۰۴/۱۷ - ۱۴:۳۰" /></label>
        <label className="full-span">توضیح اختیاری<textarea name="note" rows={2} /></label>
        <label className="file-box full-span">عکس رسید واریز<input name="receipt" type="file" accept="image/*" required /><small>اگر عکس رسید نباشد، سرور ثبت را قبول نمی‌کند.</small></label>
        <button className="primary-button" disabled={busy}>{busy ? 'در حال ثبت...' : 'ثبت رسید واریز'}</button>
      </form>
    </div>
  );
}

function DetailPanel({ room, user, onClose, onUpdated }: { room: PublicRoom; user: UserSession; onClose: () => void; onUpdated: () => void }) {
  return (
    <aside className="detail-panel">
      <div className="panel-top">
        <div>
          <b>جزئیات روم</b>
          <span>{room.roomId}</span>
        </div>
        <button className="icon-button" onClick={onClose}>×</button>
      </div>
      <RoomStatus room={room} />
      <CommissionPanel room={room} onUpdated={onUpdated} />
      {room.myRole === 'judge' && <JudgePanel room={room} onUpdated={onUpdated} />}
      {room.myRole === 'seller' && <SellerSideInfo room={room} />}
      {room.myRole === 'buyer' && <BuyerSideInfo room={room} />}
      {user.accountType === 'judge' && <NotificationsBox room={room} onUpdated={onUpdated} />}
    </aside>
  );
}

function RoomStatus({ room }: { room: PublicRoom }) {
  const activeIndex = useMemo(() => {
    if (room.stage === 'INFO_REJECTED') return 2;
    const index = stageOrder.indexOf(room.stage);
    return index === -1 ? 0 : index;
  }, [room.stage]);

  return (
    <div className="card status-card">
      <div className="card-head"><span>مرحله فعلی</span><b>{room.stageLabel}</b></div>
      <div className="meta-grid">
        <span>ID روم</span><b>{room.roomId}</b>
        <span>فروشنده</span><b>{room.sellerName || 'ثبت نشده'}</b>
        <span>خریدار</span><b>{room.buyerName || 'ثبت نشده'}</b>
      </div>
      <div className="step-list">
        {stageOrder.map((stage, index) => (
          <div key={stage} className={`step-item ${index <= activeIndex ? 'done' : ''} ${room.stage === stage ? 'current' : ''}`}>
            <span>{index + 1}</span><p>{stageTitles[stage]}</p>
          </div>
        ))}
        {room.stage === 'INFO_REJECTED' && <div className="notice danger">رد شده؛ اطلاعات قبلی حفظ شده است.</div>}
      </div>
    </div>
  );
}

function CommissionPanel({ room, onUpdated }: { room: PublicRoom; onUpdated: () => void }) {
  const [enabled, setEnabled] = useState(room.tipPercent > 0);
  const [percent, setPercent] = useState(String(room.tipPercent || 1));
  const [busy, setBusy] = useState(false);
  const canTip = room.myRole !== 'judge';

  useEffect(() => {
    setEnabled(room.tipPercent > 0);
    setPercent(String(room.tipPercent || 1));
  }, [room.tipPercent]);

  const submit = async () => {
    setBusy(true);
    try {
      await api<PublicRoom>(`/api/rooms/${room.roomId}/tip`, { method: 'POST', body: JSON.stringify({ enabled, percent: Number(percent || 0) }) });
      onUpdated();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'ثبت شیرینی انجام نشد');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card commission-card">
      <h2>کمیسیون قاضی</h2>
      <div className="commission-number">{room.totalCommissionPercent}%</div>
      <p>پایه: {room.baseCommissionPercent}% {room.tipPercent > 0 ? `+ شیرینی: ${room.tipPercent}%` : ''}</p>
      <p className="muted">{room.speedLabel}</p>
      {room.unreadJudgeNotifications > 0 && room.myRole === 'judge' && <div className="notice pulse">{room.unreadJudgeNotifications} نوتیفای جدید</div>}
      {canTip && (
        <div className="tip-box">
          <label className="check-line"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />افزودن شیرینی برای جلب توجه سریع‌تر قاضی</label>
          {enabled && <input value={percent} onChange={event => setPercent(event.target.value)} type="number" min="1" max="30" step="0.5" />}
          <button disabled={busy} onClick={submit}>ثبت شیرینی</button>
        </div>
      )}
    </div>
  );
}

function JudgePanel({ room, onUpdated }: { room: PublicRoom; onUpdated: () => void }) {
  const [reason, setReason] = useState('');
  const [holderName, setHolderName] = useState('قاضی کلاه');
  const [cardNumber, setCardNumber] = useState('0000-0000-0000-0000');
  const [sheba, setSheba] = useState('IR000000000000000000000000');
  const [note, setNote] = useState('پرداخت فقط بعد از تایید اطلاعات توسط قاضی انجام شود.');
  const [finalAmount, setFinalAmount] = useState(room.paymentReport?.paidAmount || '');
  const [finalNote, setFinalNote] = useState('');
  const [busy, setBusy] = useState(false);

  const review = async (decision: 'accepted' | 'rejected') => {
    setBusy(true);
    try {
      await api<PublicRoom>(`/api/rooms/${room.roomId}/judge-review`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
      setReason('');
      onUpdated();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'خطا در بررسی');
    } finally {
      setBusy(false);
    }
  };

  const sendCard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api<PublicRoom>(`/api/rooms/${room.roomId}/send-card`, { method: 'POST', body: JSON.stringify({ cardNumber, holderName, sheba, note }) });
      onUpdated();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'خطا در ارسال کارت');
    } finally {
      setBusy(false);
    }
  };

  const approveFinal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api<PublicRoom>(`/api/rooms/${room.roomId}/judge-final-approval`, { method: 'POST', body: JSON.stringify({ finalAmount, note: finalNote }) });
      onUpdated();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'تایید نهایی انجام نشد');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card judge-card">
      <h2>پنل عملیاتی قاضی</h2>
      {room.sellerInfo ? (
        <div className="judge-section">
          <h3>اطلاعات فروشنده</h3>
          <div className="kv"><span>عنوان</span><b>{room.sellerInfo.title}</b></div>
          <div className="kv"><span>قیمت</span><b>{room.sellerInfo.price}</b></div>
          <div className="kv"><span>آیدی</span><b>{room.sellerInfo.accountUsername}</b></div>
          <p className="box-text">{room.sellerInfo.description}</p>
          {room.sellerInfo.extraNotes && <p className="box-text muted-box">{room.sellerInfo.extraNotes}</p>}
          {room.sellerInfo.files.length > 0 && <FileList files={room.sellerInfo.files} />}
          {room.stage === 'SELLER_INFO_SENT' && (
            <div className="judge-actions">
              <textarea value={reason} onChange={event => setReason(event.target.value)} rows={2} placeholder="دلیل رد، اختیاری" />
              <button className="danger-button" disabled={busy} onClick={() => review('rejected')}>رد اطلاعات وارد شده</button>
              <button className="primary-button" disabled={busy} onClick={() => review('accepted')}>قبول اطلاعات وارد شده</button>
            </div>
          )}
        </div>
      ) : <p className="muted">هنوز اطلاعات فروشنده ارسال نشده است.</p>}

      {(room.stage === 'INFO_ACCEPTED_WAITING_CARD' || room.stage === 'CARD_SENT_WAITING_PAYMENT') && (
        <form className="judge-section mini-form" onSubmit={sendCard}>
          <h3>ارسال کارت قاضی</h3>
          <input value={holderName} onChange={event => setHolderName(event.target.value)} placeholder="نام صاحب کارت" />
          <input value={cardNumber} onChange={event => setCardNumber(event.target.value)} placeholder="شماره کارت" />
          <input value={sheba} onChange={event => setSheba(event.target.value)} placeholder="شماره شبا" />
          <textarea value={note} onChange={event => setNote(event.target.value)} rows={2} />
          <button disabled={busy}>ارسال کارت در چت</button>
        </form>
      )}

      {room.paymentReport && (
        <div className="judge-section">
          <h3>رسید واریز خریدار</h3>
          <div className="kv"><span>کد پیگیری</span><b>{room.paymentReport.trackingCode}</b></div>
          <div className="kv"><span>مبلغ</span><b>{room.paymentReport.paidAmount}</b></div>
          <div className="kv"><span>زمان واریز</span><b>{room.paymentReport.depositDate}</b></div>
          {room.paymentReport.receipt?.downloadUrl && <a className="receipt-link" href={fileUrl(room.paymentReport.receipt.downloadUrl)} target="_blank" rel="noreferrer">باز کردن عکس رسید واریز</a>}
          {room.stage === 'BUYER_DEPOSIT_RECEIPT_SENT' && (
            <form className="mini-form" onSubmit={approveFinal}>
              <input value={finalAmount} onChange={event => setFinalAmount(event.target.value)} placeholder="مبلغ نهایی تاییدشده" required />
              <textarea value={finalNote} onChange={event => setFinalNote(event.target.value)} rows={2} placeholder="توضیح اختیاری" />
              <button className="primary-button" disabled={busy}>تایید نهایی مبلغ</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function FileList({ files }: { files: { id: string; originalName: string; mimeType: string; size: number; downloadUrl?: string }[] }) {
  return (
    <div className="file-list">
      {files.map(file => (
        <a key={file.id} href={fileUrl(file.downloadUrl)} target="_blank" rel="noreferrer">
          <b>{file.originalName}</b><small>{formatBytes(file.size)}</small>
        </a>
      ))}
    </div>
  );
}

function SellerSideInfo({ room }: { room: PublicRoom }) {
  return (
    <div className="card">
      <h2>وضعیت اطلاعات فروش</h2>
      {room.sellerInfo ? (
        <>
          <p>آخرین ارسال: {formatDateTime(room.sellerInfo.sentAt)}</p>
          {room.sellerInfo.review?.decision === 'rejected' && <div className="notice danger">رد شده: {room.sellerInfo.review.reason || 'بدون توضیح'}</div>}
          {room.sellerInfo.review?.decision === 'accepted' && <div className="notice success">اطلاعات توسط قاضی تایید شد.</div>}
        </>
      ) : <p className="muted">هنوز اطلاعات را ارسال نکرده‌ای.</p>}
    </div>
  );
}

function BuyerSideInfo({ room }: { room: PublicRoom }) {
  return (
    <div className="card">
      <h2>وضعیت پرداخت</h2>
      {room.cardInfo ? (
        <div className="card-info-box">
          <p>نام: <b>{room.cardInfo.holderName}</b></p>
          <p>کارت: <b>{room.cardInfo.cardNumber}</b></p>
          <p>شبا: <b>{room.cardInfo.sheba}</b></p>
        </div>
      ) : <p className="muted">کارت قاضی هنوز ارسال نشده است.</p>}
      {room.paymentReport && <div className="notice success">رسید واریز ثبت شد و منتظر تایید قاضی است.</div>}
      {room.finalApproval && <div className="notice success">مبلغ نهایی تایید شد: {room.finalApproval.finalAmount}</div>}
    </div>
  );
}

function NotificationsBox({ room, onUpdated }: { room: PublicRoom; onUpdated: () => void }) {
  const readAll = async () => {
    try {
      await api<PublicRoom>(`/api/rooms/${room.roomId}/notifications/read`, { method: 'POST' });
      onUpdated();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'نوتیفای‌ها خوانده نشد');
    }
  };

  const notifications = room.notifications || [];
  return (
    <div className="card notifications-card">
      <div className="card-head"><span>نوتیفای قاضی</span>{notifications.length > 0 && <button onClick={readAll}>خواندم</button>}</div>
      {notifications.length === 0 && <p className="muted">نوتیفایی وجود ندارد.</p>}
      {notifications.slice().reverse().map(item => (
        <div key={item.id} className={`notification-item ${item.read ? 'read' : ''}`}>
          <b>{item.text}</b><span>{formatDateTime(item.createdAt)}</span>
        </div>
      ))}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
