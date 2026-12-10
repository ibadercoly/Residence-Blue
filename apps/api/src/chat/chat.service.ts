import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ChatMessageType, Role } from '@prisma/client';
import { ChatMessageDto, ChatMessagesListResponse, ChatStreamEvent } from '@residence-blue/shared';
import { concat, filter, from, map, Observable, Subject } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { CreateChatMessageDto } from './chat.dto';
import { deleteChatAudioFile, saveChatAudioFile, UploadedChatAudioFile } from './chat-audio.util';

const MAX_HISTORY_MESSAGES = 50;
const ALLOWED_CHAT_ROLES = new Set<string>(['DIRECTION', 'RECEPTION']);

export interface ChatActorUser {
  id: string;
  role: string;
  fullName?: string;
  email?: string;
}

interface BufferedChatEvent {
  eventId: number;
  type: 'MESSAGE_CREATED' | 'MESSAGES_READ' | 'MESSAGE_DELETED';
  message?: ChatMessageDto;
  readerId?: string;
  messageIds?: string[];
  deletedMessageId?: string;
  senderId?: string;
  receiverId?: string | null;
  recipientScopeIds?: string[];
  timestamp: string;
}

@Injectable()
export class ChatService {
  private readonly events$ = new Subject<BufferedChatEvent>();
  private readonly recentBuffer: BufferedChatEvent[] = [];
  private nextEventId = 1;

  constructor(private readonly prisma: PrismaService) {}

  private normalizeRole(role?: string | null): string {
    const upper = String(role || '').toUpperCase();
    if (upper === 'ADMIN' || upper === 'MANAGER') return 'DIRECTION';
    if (upper === 'RECEPTIONIST') return 'RECEPTION';
    return upper;
  }

  private assertChatUser(user: any): ChatActorUser {
    const normalizedRole = this.normalizeRole(user?.role);
    if (!user?.id || !ALLOWED_CHAT_ROLES.has(normalizedRole)) {
      throw new ForbiddenException(
        'La messagerie interne est strictement réservée à la Direction et à la Réception.',
      );
    }
    return {
      id: user.id,
      role: normalizedRole,
      fullName: user.fullName || user.email || normalizedRole,
      email: user.email,
    };
  }

  private formatMessage(raw: any): ChatMessageDto {
    const senderName =
      raw?.sender?.fullName?.trim() ||
      raw?.sender?.email ||
      (raw?.sender?.role === 'DIRECTION' ? 'Direction' : 'Réception');
    return {
      id: raw.id,
      senderId: raw.senderId,
      senderName,
      senderRole: this.normalizeRole(raw?.sender?.role),
      receiverId: raw.receiverId ?? null,
      content: raw.content ?? '',
      type: raw.type === 'AUDIO' ? 'AUDIO' : 'TEXT',
      audioUrl: raw.audioUrl ?? null,
      isRead: Boolean(raw.isRead),
      createdAt: new Date(raw.createdAt).toISOString(),
    };
  }

  private emitEvent(evt: Omit<BufferedChatEvent, 'eventId' | 'timestamp'>): void {
    const full: BufferedChatEvent = {
      ...evt,
      eventId: this.nextEventId++,
      timestamp: new Date().toISOString(),
    };
    this.recentBuffer.push(full);
    if (this.recentBuffer.length > 100) {
      this.recentBuffer.shift();
    }
    this.events$.next(full);
  }

  private async validateOptionalReceiver(receiverId?: string): Promise<string | null> {
    if (!receiverId) return null;
    const target = await this.prisma.user.findUnique({
      where: { id: receiverId },
      select: { id: true, role: true, isActive: true, deletedAt: true },
    });
    if (!target || !target.isActive || target.deletedAt) {
      throw new NotFoundException('Destinataire introuvable ou inactif.');
    }
    const targetRole = this.normalizeRole(target.role);
    if (!ALLOWED_CHAT_ROLES.has(targetRole)) {
      throw new ForbiddenException(
        'Les messages internes ne peuvent être envoyés qu’à la Direction ou à la Réception.',
      );
    }
    return target.id;
  }

  async listMessages(rawUser: any): Promise<ChatMessagesListResponse> {
    const actor = this.assertChatUser(rawUser);

    const visibleWhere = {
      OR: [
        { receiverId: null },
        { senderId: actor.id },
        { receiverId: actor.id },
      ],
    };

    const rows = await this.prisma.chatMessage.findMany({
      where: visibleWhere,
      orderBy: { createdAt: 'desc' },
      take: MAX_HISTORY_MESSAGES,
      include: {
        sender: { select: { id: true, fullName: true, email: true, role: true } },
      },
    });

    const unreadIds = rows
      .filter(
        (m) =>
          !m.isRead &&
          m.senderId !== actor.id &&
          (m.receiverId === null || m.receiverId === actor.id),
      )
      .map((m) => m.id);

    if (unreadIds.length > 0) {
      await this.prisma.chatMessage.updateMany({
        where: { id: { in: unreadIds } },
        data: { isRead: true },
      });
      this.emitEvent({
        type: 'MESSAGES_READ',
        readerId: actor.id,
        messageIds: unreadIds,
      });
    }

    const unreadSet = new Set(unreadIds);
    const items = rows
      .reverse()
      .map((row) =>
        this.formatMessage(unreadSet.has(row.id) ? { ...row, isRead: true } : row),
      );

    return { items, unreadCount: 0 };
  }

  async sendTextMessage(
    rawUser: any,
    dto: CreateChatMessageDto,
    idempotencyKey?: string,
  ): Promise<ChatMessageDto> {
    const actor = this.assertChatUser(rawUser);
    const trimmedContent = (dto.content || '').trim();
    if (!trimmedContent) {
      throw new BadRequestException('Le message ne peut pas être vide.');
    }

    const cleanKey = idempotencyKey?.trim();
    if (cleanKey) {
      const existingOp = await this.prisma.syncOperation.findUnique({
        where: { idempotencyKey: cleanKey },
      });
      if (existingOp?.result && existingOp.userId === actor.id) {
        return existingOp.result as unknown as ChatMessageDto;
      }
    }

    const receiverId = await this.validateOptionalReceiver(dto.receiverId);

    const created = await this.prisma.chatMessage.create({
      data: {
        senderId: actor.id,
        receiverId,
        content: trimmedContent,
        type: ChatMessageType.TEXT,
        audioUrl: null,
        isRead: false,
      },
      include: {
        sender: { select: { id: true, fullName: true, email: true, role: true } },
      },
    });

    const formatted = this.formatMessage(created);

    if (cleanKey) {
      await this.prisma.syncOperation
        .create({
          data: {
            idempotencyKey: cleanKey,
            userId: actor.id,
            result: formatted as any,
          },
        })
        .catch(() => undefined);
    }

    this.emitEvent({
      type: 'MESSAGE_CREATED',
      message: formatted,
    });

    return formatted;
  }

  async uploadAudioMessage(
    rawUser: any,
    file: UploadedChatAudioFile | undefined,
    receiverIdRaw?: string,
  ): Promise<{ message: ChatMessageDto; audioUrl: string }> {
    const actor = this.assertChatUser(rawUser);
    if (!file || !file.buffer) {
      throw new BadRequestException('Aucun fichier audio fourni (champ "audio" requis).');
    }

    const receiverId = await this.validateOptionalReceiver(receiverIdRaw);
    const savedFile = saveChatAudioFile(file.mimetype, file.buffer);

    const created = await this.prisma.chatMessage.create({
      data: {
        senderId: actor.id,
        receiverId,
        content: 'Message vocal',
        type: ChatMessageType.AUDIO,
        audioUrl: savedFile.audioUrl,
        isRead: false,
      },
      include: {
        sender: { select: { id: true, fullName: true, email: true, role: true } },
      },
    });

    const formatted = this.formatMessage(created);
    this.emitEvent({
      type: 'MESSAGE_CREATED',
      message: formatted,
    });

    return { message: formatted, audioUrl: savedFile.audioUrl };
  }

  async deleteMessage(rawUser: any, messageId: string): Promise<{ deletedId: string }> {
    const actor = this.assertChatUser(rawUser);
    const existing = await this.prisma.chatMessage.findUnique({
      where: { id: messageId },
    });
    if (!existing) {
      throw new NotFoundException('Message introuvable.');
    }
    if (
      existing.receiverId !== null &&
      existing.receiverId !== actor.id &&
      existing.senderId !== actor.id
    ) {
      throw new ForbiddenException('Accès refusé à ce message.');
    }
    if (existing.senderId !== actor.id && actor.role !== 'DIRECTION') {
      throw new ForbiddenException('Vous ne pouvez supprimer que vos propres messages.');
    }

    await this.prisma.chatMessage.delete({
      where: { id: existing.id },
    });

    if (existing.type === ChatMessageType.AUDIO && existing.audioUrl) {
      deleteChatAudioFile(existing.audioUrl);
    }

    this.emitEvent({
      type: 'MESSAGE_DELETED',
      deletedMessageId: existing.id,
      senderId: existing.senderId,
      receiverId: existing.receiverId,
    });

    return { deletedId: existing.id };
  }

  async getUnreadCount(rawUser: any): Promise<{ unreadCount: number }> {
    const actor = this.assertChatUser(rawUser);
    const unreadCount = await this.prisma.chatMessage.count({
      where: {
        isRead: false,
        senderId: { not: actor.id },
        OR: [{ receiverId: null }, { receiverId: actor.id }],
      },
    });
    return { unreadCount };
  }

  getStream(rawUser: any, lastEventId?: number): Observable<ChatStreamEvent> {
    const actor = this.assertChatUser(rawUser);

    const isRelevant = (evt: BufferedChatEvent): boolean => {
      if (evt.type === 'MESSAGE_CREATED' && evt.message) {
        return (
          evt.message.receiverId === null ||
          evt.message.receiverId === actor.id ||
          evt.message.senderId === actor.id
        );
      }
      if (evt.type === 'MESSAGES_READ') {
        return true;
      }
      if (evt.type === 'MESSAGE_DELETED' && evt.deletedMessageId) {
        return (
          evt.receiverId === null ||
          evt.receiverId === undefined ||
          evt.receiverId === actor.id ||
          evt.senderId === actor.id
        );
      }
      return false;
    };

    const toClient = (evt: BufferedChatEvent): ChatStreamEvent => ({
      eventId: evt.eventId,
      type: evt.type,
      message: evt.message,
      readerId: evt.readerId,
      messageIds: evt.messageIds,
      deletedMessageId: evt.deletedMessageId,
      timestamp: evt.timestamp,
    });

    const replay =
      typeof lastEventId === 'number' && !Number.isNaN(lastEventId)
        ? this.recentBuffer.filter((e) => e.eventId > lastEventId && isRelevant(e)).map(toClient)
        : [];

    const live$ = this.events$.asObservable().pipe(filter(isRelevant), map(toClient));
    return replay.length > 0 ? concat(from(replay), live$) : live$;
  }

  static isAllowedChatRole(role?: string | null): boolean {
    const upper = String(role || '').toUpperCase();
    return upper === Role.DIRECTION || upper === Role.RECEPTION || upper === 'ADMIN' || upper === 'MANAGER' || upper === 'RECEPTIONIST';
  }
}
