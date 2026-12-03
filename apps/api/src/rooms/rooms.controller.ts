import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  MessageEvent,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  Sse,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { map, merge, Observable, takeUntil, timer } from 'rxjs';
import * as fs from 'fs';
import * as path from 'path';
import { RoomsService } from './rooms.service';
import { RoomInterventionsService } from './room-interventions.service';
import { CreateRoomInterventionDto } from './dto/create-room-intervention.dto';
import { RejectRoomInterventionDto } from './dto/reject-room-intervention.dto';
import { ApproveRoomInterventionDto } from './dto/approve-room-intervention.dto';
import { AvailableRoomsQueryDto } from './dto/available-rooms-query.dto';
import { UpdateRoomStatusDto } from './dto/update-room-status.dto';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { CreateRoomTypeDto, UpdateRoomTypeDto } from './dto/create-room-type.dto';
import { Acces } from '../common/decorators/acces.decorator';
import { AllowDeferredRoles, Public, Roles } from '../common/decorators/roles.decorator';
import { SessionRevocationService } from '../auth/session-revocation.service';
import { hasSpecialPermission, isHousekeepingAccount, Role } from '@residence-blue/shared';
import { maskAmountsInPayload } from '../common/utils/mask-amounts.util';
import { getUploadsDir, UploadedImageFile } from './rooms-image.util';

@Controller('rooms')
export class RoomsController {
  constructor(
    private readonly roomsService: RoomsService,
    private readonly roomInterventionsService: RoomInterventionsService,
    @Optional() private readonly sessionRevocation?: SessionRevocationService,
  ) {}

  /**
   * Consultation du catalogue et des statuts des chambres.
   * Accessible à tous les rôles autorisés de l'hôtel (y compris MAINTENANCE pour les interventions).
   */
  @AllowDeferredRoles()
  @Acces({
    anyScreens: [
      { screen: 'chambres', level: 'LECTURE' },
      { screen: 'planning', level: 'LECTURE' },
      // accueil non inclus : /rooms est dédié Chambres, Planning et Facturation
      { screen: 'facturation', level: 'LECTURE' },
    ],
  })
  @Get()
  async findAll(@Req() req: Request) {
    const user = (req as any)?.user;
    const rooms = await this.roomsService.findAll(user);
    return hasSpecialPermission(user, 'voir_montants') ? rooms : maskAmountsInPayload(rooms);
  }

  /**
   * Retourne uniquement les chambres disponibles (actives, hors Maintenance, sans chevauchement)
   * sur une période [checkIn, checkOut[.
   */
  @Acces({
    anyScreens: [
      { screen: 'chambres', level: 'LECTURE' },
      { screen: 'planning', level: 'LECTURE' },
    ],
  })
  @Get('available')
  async findAvailable(@Query() query: AvailableRoomsQueryDto, @Req() req: Request) {
    const rooms = await this.roomsService.findAvailable(query);
    const user = (req as any)?.user;
    return hasSpecialPermission(user, 'voir_montants') ? rooms : maskAmountsInPayload(rooms);
  }

  /**
   * Consultation publique des photos des chambres enregistrées sur disque.
   */
  @Public()
  @Get('images/:filename')
  serveImage(@Param('filename') filename: string, @Res() res: Response) {
    if (!/^[0-9a-fA-F-]{36}\.(webp|jpg|jpeg|png)$/.test(filename)) {
      throw new NotFoundException('Image introuvable.');
    }
    const dir = getUploadsDir();
    const filePath = path.join(dir, filename);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('Image introuvable.');
    }

    const ext = path.extname(filename).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.webp': 'image/webp',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
    };
    const contentType = mimeMap[ext] || 'application/octet-stream';

    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'",
    });

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  }

  /**
   * Flux temps réel SSE des changements de statut des chambres.
   * Réservé strictement à RECEPTION, DIRECTION et MAINTENANCE (Technique).
   */
  @Get('stream')
  @Sse()
  @AllowDeferredRoles()
  @Roles(Role.DIRECTION, Role.RECEPTION, Role.MAINTENANCE)
  streamRoomStatus(@Req() req: Request): Observable<MessageEvent> {
    const user = (req as any)?.user;
    const rawLastId =
      (req.headers['last-event-id'] as string | undefined) ||
      (req.query?.lastEventId as string | undefined);
    const lastEventId = rawLastId ? Number(rawLastId) : undefined;

    const updates$ = this.roomsService.getRoomEventStream(lastEventId).pipe(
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
    return this.sessionRevocation && user?.id
      ? stream$.pipe(takeUntil(this.sessionRevocation.onUserRevoked(user.id)))
      : stream$;
  }

  /**
   * Liste des demandes d'intervention technique selon le rôle connecté.
   */
  @AllowDeferredRoles()
  @Roles(Role.DIRECTION, Role.RECEPTION, Role.HOUSEKEEPING, Role.MAINTENANCE)
  @Get('interventions')
  async listInterventions(@Query('status') status: string | undefined, @Req() req: Request) {
    return this.roomInterventionsService.listRequests((req as any).user, status);
  }

  /**
   * Détail d'une demande d'intervention technique par identifiant (403 si hors cible Technique).
   */
  @AllowDeferredRoles()
  @Roles(Role.DIRECTION, Role.RECEPTION, Role.HOUSEKEEPING, Role.MAINTENANCE)
  @Get('interventions/:id')
  async getIntervention(@Param('id') id: string, @Req() req: Request) {
    return this.roomInterventionsService.getRequestById(id, (req as any).user);
  }

  /**
   * Notifications d'intervention destinées au rôle connecté (DIRECTION, RECEPTION, HOUSEKEEPING, MAINTENANCE).
   */
  @AllowDeferredRoles()
  @Roles(Role.DIRECTION, Role.RECEPTION, Role.HOUSEKEEPING, Role.MAINTENANCE)
  @Get('interventions/notifications')
  async listInterventionNotifications(@Req() req: Request) {
    return this.roomInterventionsService.listNotificationsForUser((req as any).user);
  }

  /**
   * Validation par la Direction d'une demande d'intervention -> APPROVED + notification MAINTENANCE.
   */
  @Roles(Role.DIRECTION)
  @Post('interventions/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approveIntervention(
    @Param('id') id: string,
    @Body() dto: ApproveRoomInterventionDto,
    @Req() req: Request,
  ) {
    const user = (req as any).user;
    const ip = req.ip || req.socket.remoteAddress || undefined;
    return this.roomInterventionsService.approveRequest(id, user, ip, dto);
  }

  /**
   * Refus par la Direction d'une demande d'intervention -> REJECTED + notification RECEPTION & HOUSEKEEPING.
   */
  @Roles(Role.DIRECTION)
  @Post('interventions/:id/reject')
  @HttpCode(HttpStatus.OK)
  async rejectIntervention(
    @Param('id') id: string,
    @Body() dto: RejectRoomInterventionDto,
    @Req() req: Request,
  ) {
    const user = (req as any).user;
    const ip = req.ip || req.socket.remoteAddress || undefined;
    return this.roomInterventionsService.rejectRequest(id, dto, user, ip);
  }

  /**
   * Fin de réparation par l'équipe Technique (MAINTENANCE uniquement) -> COMPLETED + chambre en CLEANING.
   */
  @AllowDeferredRoles()
  @Roles(Role.MAINTENANCE)
  @Post('interventions/:id/complete')
  @HttpCode(HttpStatus.OK)
  async completeIntervention(@Param('id') id: string, @Req() req: Request) {
    const user = (req as any).user;
    const ip = req.ip || req.socket.remoteAddress || undefined;
    return this.roomInterventionsService.completeRequest(id, user, ip);
  }

  /**
   * Détail d'une chambre par identifiant.
   */
  @AllowDeferredRoles()
  @Acces({
    anyScreens: [
      { screen: 'chambres', level: 'LECTURE' },
      { screen: 'planning', level: 'LECTURE' },
    ],
  })
  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: Request) {
    const user = (req as any)?.user;
    const room = await this.roomsService.findOne(id, user);
    return hasSpecialPermission(user, 'voir_montants') ? room : maskAmountsInPayload(room);
  }

  /**
   * Création d'une nouvelle chambre avec image optionnelle (Réservé DIRECTION).
   */
  @Acces({ directorOnly: true })
  @Post()
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async create(
    @Body() dto: CreateRoomDto,
    @UploadedFile() file: UploadedImageFile | undefined,
    @Req() req: Request,
  ) {
    const userId = (req as any).user?.id || undefined;
    const ip = req.ip || req.socket.remoteAddress || undefined;

    return this.roomsService.createRoom(dto, file, userId, ip);
  }

  /**
   * Modification d'une chambre via PATCH (Réservé DIRECTION).
   * BUG-005 : champ status interdit ici, seul /rooms/:id/status change le statut.
   */
  @Acces({ directorOnly: true })
  @Patch(':id')
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async updatePatch(
    @Param('id') id: string,
    @Body() dto: UpdateRoomDto,
    @UploadedFile() file: UploadedImageFile | undefined,
    @Req() req: Request,
  ) {
    const userId = (req as any).user?.id || undefined;
    const ip = req.ip || req.socket.remoteAddress || undefined;

    return this.roomsService.updateRoom(id, dto, file, userId, ip);
  }

  /**
   * Modification d'une chambre via PUT (Réservé DIRECTION).
   * BUG-005 : champ status interdit ici, seul /rooms/:id/status change le statut.
   */
  @Acces({ directorOnly: true })
  @Put(':id')
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async updatePut(
    @Param('id') id: string,
    @Body() dto: UpdateRoomDto,
    @UploadedFile() file: UploadedImageFile | undefined,
    @Req() req: Request,
  ) {
    const userId = (req as any).user?.id || undefined;
    const ip = req.ip || req.socket.remoteAddress || undefined;

    return this.roomsService.updateRoom(id, dto, file, userId, ip);
  }

  /**
   * Suppression définitive d'une chambre (Réservé DIRECTION).
   * Refus 409 si historique présent (réservations / factures).
   */
  @Acces({ directorOnly: true })
  @Delete(':id')
  async delete(@Param('id') id: string, @Req() req: Request) {
    const userId = (req as any).user?.id || undefined;
    const ip = req.ip || req.socket.remoteAddress || undefined;

    return this.roomsService.deleteRoom(id, userId, ip);
  }

  /**
   * Retrait de la photo d'une chambre (Réservé DIRECTION).
   */
  @Acces({ directorOnly: true })
  @Delete(':id/image')
  async removeImage(@Param('id') id: string, @Req() req: Request) {
    const userId = (req as any).user?.id || undefined;
    const ip = req.ip || req.socket.remoteAddress || undefined;

    return this.roomsService.updateRoom(id, { removeImage: true }, undefined, userId, ip);
  }

  /**
   * Constat d'un problème dans une chambre par le Ménage ou l'Assistant de Réception.
   * Crée une demande PENDING_DIRECTOR en attente d'accord de la Direction.
   */
  @Roles(Role.HOUSEKEEPING, Role.RECEPTION)
  @Post(':id/intervention')
  async createIntervention(
    @Param('id') id: string,
    @Body() dto: CreateRoomInterventionDto,
    @Req() req: Request,
  ) {
    const user = (req as any).user;
    const ip = req.ip || req.socket.remoteAddress || undefined;
    return this.roomInterventionsService.createRequest(id, dto, user, ip);
  }

  /**
   * Modification du statut d'une chambre selon la matrice des rôles et la machine à états.
   * Habilité pour DIRECTION, RECEPTION, HOUSEKEEPING et MAINTENANCE.
   */
  @AllowDeferredRoles()
  @Acces({ screen: 'chambres', level: 'LECTURE', specialPermission: 'changer_etat_chambre' })
  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateRoomStatusDto,
    @Req() req: Request,
  ) {
    const user = (req as any).user;
    const rawRole = String(user?.role || '').toUpperCase();
    const effectiveRole =
      rawRole === 'ADMIN' || rawRole === 'MANAGER'
        ? 'DIRECTION'
        : rawRole === 'RECEPTIONIST'
          ? 'RECEPTION'
          : ['DIRECTION', 'RECEPTION', 'HOUSEKEEPING', 'MAINTENANCE'].includes(rawRole)
            ? rawRole
            : isHousekeepingAccount(user)
              ? 'HOUSEKEEPING'
              : rawRole;
    const userId = user?.id || undefined;
    const ip = req.ip || req.socket.remoteAddress || undefined;

    const updated = await this.roomsService.updateStatus(id, dto, effectiveRole, userId, ip);
    // BUG-011 : ne jamais fuiter les montants FCFA vers un profil sans droit voir_montants.
    return hasSpecialPermission(user, 'voir_montants') ? updated : maskAmountsInPayload(updated);
  }
}

@Controller('room-types')
export class RoomTypesController {
  constructor(private readonly roomsService: RoomsService) {}

  /**
   * Création d'une catégorie et définition de son tarif.
   * Réservé exclusivement à la DIRECTION.
   */
  @Acces({ directorOnly: true })
  @Post()
  async create(@Body() dto: CreateRoomTypeDto, @Req() req: Request) {
    const userId = (req as any).user?.id || undefined;
    const ip = req.ip || req.socket.remoteAddress || undefined;

    return this.roomsService.createRoomType(dto, userId, ip);
  }

  /**
   * Mise à jour du tarif d'une catégorie de chambre.
   * Réservé exclusivement à la DIRECTION.
   */
  @Acces({ directorOnly: true })
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateRoomTypeDto,
    @Req() req: Request,
  ) {
    const userId = (req as any).user?.id || undefined;
    const ip = req.ip || req.socket.remoteAddress || undefined;

    return this.roomsService.updateRoomType(id, dto, userId, ip);
  }
}
