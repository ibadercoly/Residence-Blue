export type ChatMessageType = 'TEXT' | 'AUDIO';

export interface ChatMessageDto {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  receiverId: string | null;
  content: string;
  type: ChatMessageType;
  audioUrl: string | null;
  isRead: boolean;
  createdAt: string;
  pendingOffline?: boolean;
}

export interface ChatMessagesListResponse {
  items: ChatMessageDto[];
  unreadCount: number;
}

export interface ChatStreamEvent {
  eventId: number;
  type: 'MESSAGE_CREATED' | 'MESSAGES_READ' | 'MESSAGE_DELETED' | 'HEARTBEAT';
  message?: ChatMessageDto;
  readerId?: string;
  messageIds?: string[];
  deletedMessageId?: string;
  timestamp: string;
}
