export type AccountType = 'user' | 'judge';
export type RoomRole = 'seller' | 'buyer' | 'judge';

export interface UserSession {
  id: string;
  displayName: string;
  username: string;
  email?: string;
  accountType: AccountType;
}

export type DealStage =
  | 'WAITING_PARTNER'
  | 'WAITING_SELLER_INFO'
  | 'SELLER_INFO_SENT'
  | 'INFO_REJECTED'
  | 'INFO_ACCEPTED_WAITING_CARD'
  | 'CARD_SENT_WAITING_PAYMENT'
  | 'BUYER_DEPOSIT_RECEIPT_SENT'
  | 'FINAL_AMOUNT_APPROVED';

export type ChatMessageKind =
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

export interface MessageAttachment {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  downloadUrl?: string;
  visibleToJudgeOnly: boolean;
}

export interface ChatMessage {
  id: string;
  role: RoomRole | 'system';
  kind: ChatMessageKind;
  text: string;
  createdAt: string;
  attachment?: MessageAttachment;
}

export interface RoomSummary {
  roomId: string;
  title: string;
  stage: DealStage;
  stageLabel: string;
  sellerName?: string;
  buyerName?: string;
  createdAt: string;
  updatedAt: string;
  baseCommissionPercent: number;
  tipPercent: number;
  totalCommissionPercent: number;
  speedLabel: string;
  unreadJudgeNotifications: number;
  myRole?: RoomRole;
}

export interface SellerInfoFile {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  downloadUrl?: string;
}

export interface SellerInfoView {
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
  files: SellerInfoFile[];
}

export interface CardInfo {
  holderName: string;
  cardNumber: string;
  sheba: string;
  note?: string;
  sentAt: string;
}

export interface PaymentReport {
  trackingCode: string;
  paidAmount: string;
  depositDate: string;
  note?: string;
  reportedAt: string;
  receipt?: MessageAttachment;
}

export interface FinalApproval {
  finalAmount: string;
  note?: string;
  approvedAt: string;
}

export interface JudgeNotification {
  id: string;
  roomId: string;
  text: string;
  createdAt: string;
  read: boolean;
}

export interface PublicRoom {
  roomId: string;
  title: string;
  myRole: RoomRole;
  stage: DealStage;
  stageLabel: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
  sellerName?: string;
  buyerName?: string;
  baseCommissionPercent: number;
  tipPercent: number;
  totalCommissionPercent: number;
  speedLabel: string;
  sellerInfoStatus: {
    submitted: boolean;
    sentAt?: string;
    review?: {
      decision: 'accepted' | 'rejected';
      reason?: string;
      reviewedAt: string;
    };
  };
  sellerInfo?: SellerInfoView;
  cardInfo?: CardInfo;
  paymentReport?: PaymentReport;
  finalApproval?: FinalApproval;
  notifications?: JudgeNotification[];
  unreadJudgeNotifications: number;
}

export interface DashboardStats {
  roomsCount: number;
  waitingJudgeCount: number;
  activeRoomsCount: number;
  finalApprovedCount: number;
  unreadJudgeNotifications: number;
}
