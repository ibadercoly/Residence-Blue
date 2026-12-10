import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  MessageEvent,
  NotFoundException,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  Sse,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '@residence-blue/shared';
import { Request, Response } from 'express';
import * as fs from 'fs';
import { map, merge, Observable, takeUntil, timer } from 'rxjs';
import { SessionRevocationService } from '../auth/session-revocation.service';
import { Roles } from '../common/decorators/roles.decorator';
import {
  MAX_CHAT_AUDIO_SIZE_BYTES,
  resolveChatAudioFile,
  UploadedChatAudioFile,
} from './chat-audio.util';
import { CreateChatMessageDto, UploadChatAudioDto } from './chat.dto';
import { ChatService } from './chat.service';

@Controller('chat')
@Roles(Role.DIRECTION, Role.RECEPTION)
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    @Optional() private readonly sessionRevocation?: SessionRevocationService,
  ) {}

  @Get('messages')
  @Roles(Role.DIRECTION, Role.RECEPTION)
  async listMessages(@Req() req: Request) {
    return this.chatService.listMessages((req as any)?.user);
  }

  @Get('unread-count')
  @Roles(Role.DIRECTION, Role.RECEPTION)
  async getUnreadCount(@Req() req: Request) {
    return this.chatService.getUnreadCount((req as any)?.user);
  }

  @Post('messages')
  @Roles(Role.DIRECTION, Role.RECEPTION)
  async sendTextMessage(
    @Body() dto: CreateChatMessageDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: Request,
  ) {
    return this.chatService.sendTextMessage((req as any)?.user, dto, idempotencyKey);
  }

  @Delete('messages/:id')
  @Roles(Role.DIRECTION, Role.RECEPTION)
  async deleteMessage(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.chatService.deleteMessage((req as any)?.user, id);
  }

  @Post('upload-audio')
  @Roles(Role.DIRECTION, Role.RECEPTION)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor('audio', {
      limits: { fileSize: MAX_CHAT_AUDIO_SIZE_BYTES },
    }),
  )
  async uploadAudio(
    @UploadedFile() file: UploadedChatAudioFile | undefined,
    @Body() dto: UploadChatAudioDto,
    @Req() req: Request,
  ) {
    return this.chatService.uploadAudioMessage((req as any)?.user, file, dto?.receiverId);
  }

  @Get('audio/:filename')
  @Roles(Role.DIRECTION, Role.RECEPTION)
  serveAudio(@Param('filename') filename: string, @Res() res: Response) {
    const resolved = resolveChatAudioFile(filename);
    if (!resolved) {
      throw new NotFoundException('Fichier audio introuvable.');
    }
    const stat = fs.statSync(resolved.filePath);
    res.set({
      'Content-Type': resolved.contentType,
      'Content-Length': String(stat.size),
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=86400',
      'Content-Security-Policy': "default-src 'none'",
    });
    fs.createReadStream(resolved.filePath).pipe(res);
  }

  @Get('stream')
  @Sse()
  @Roles(Role.DIRECTION, Role.RECEPTION)
  streamMessages(@Req() req: Request): Observable<MessageEvent> {
    const user = (req as any)?.user;
    const rawLastId =
      (req.headers['last-event-id'] as string | undefined) ||
      (req.query?.lastEventId as string | undefined);
    const lastEventId = rawLastId ? Number(rawLastId) : undefined;

    const updates$ = this.chatService.getStream(user, lastEventId).pipe(
      map(
        (evt) =>
          ({
            id: String(evt.eventId),
            data: evt,
          }) as MessageEvent,
      ),
    );
    const heartbeat$ = timer(0, 25000).pipe(
      map(
        () =>
          ({
            data: { type: 'HEARTBEAT', timestamp: new Date().toISOString() },
          }) as MessageEvent,
      ),
    );
    const stream$ = merge(updates$, heartbeat$);
    return user?.id && this.sessionRevocation
      ? stream$.pipe(takeUntil(this.sessionRevocation.onUserRevoked(user.id)))
      : stream$;
  }
}
