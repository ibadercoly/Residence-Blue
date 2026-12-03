import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  MessageEvent,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Sse,
} from '@nestjs/common';
import { Request } from 'express';
import { Observable, map, merge, takeUntil, timer } from 'rxjs';
import { Role } from '@residence-blue/shared';
import { Acces } from '../common/decorators/acces.decorator';
import { AlwaysAvailable } from '../common/decorators/always-available.decorator';
import { AllowDeferredRoles, Roles } from '../common/decorators/roles.decorator';
import { SessionRevocationService } from '../auth/session-revocation.service';
import { DailyStaffService } from './daily-staff.service';
import { StaffEventsService } from './staff-events.service';
import { getDakarServiceDateKey, getStaffClockNow } from './staff-day.util';
import {
  AssignHousekeepingRoomDto,
  DashboardReplacementDto,
  OverviewQueryDto,
  StaffTargetUserDto,
  UpdateDayShiftHoursDto,
} from './dto/daily-staff.dto';

@Controller('equipe-du-jour')
export class DailyStaffController {
  constructor(
    private readonly dailyStaffService: DailyStaffService,
    private readonly staffEvents: StaffEventsService,
    private readonly sessionRevocation: SessionRevocationService,
  ) {}

  /** État de service du compte connecté (tous les métiers, calculé côté serveur). */
  @Get('moi')
  @AlwaysAvailable()
  @Acces({ allowAuthenticated: true })
  async myStatus(@Req() req: Request) {
    return this.dailyStaffService.getMyStatus((req as any).user);
  }

  /** Carte « Équipe du jour » : réservée à la réception et à la direction. */
  @Get()
  @Roles(Role.RECEPTION, Role.DIRECTION)
  async overview(@Query() query: OverviewQueryDto) {
    return this.dailyStaffService.getOverview(query.day || 'today');
  }

  /** Flux temps réel pour actualiser la carte « Équipe du jour » (< 2s). */
  @Get('stream')
  @Sse()
  @AlwaysAvailable()
  @Roles(Role.RECEPTION, Role.DIRECTION)
  streamOverview(@Req() req: Request): Observable<MessageEvent> {
    const user = (req as any)?.user;
    const updates$ = this.staffEvents.overviewChanged$.pipe(
      map(
        (evt) =>
          ({
            data: { type: 'OVERVIEW_CHANGED', ...evt },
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
    // BUG-037 : couper immédiatement le flux SSE si la Directrice désactive ou révoque le compte
    return user?.id
      ? stream$.pipe(takeUntil(this.sessionRevocation.onUserRevoked(user.id)))
      : stream$;
  }

  /** Cuisiniers actuellement en service (pour le choix « Pour : » à la prise de commande). */
  @Get('cuisiniers-en-service')
  @Acces('restaurant', 'LECTURE')
  async cooksInService() {
    const now = getStaffClockNow();
    const cooks = await this.dailyStaffService.getCooksInService(now);
    return {
      serviceDate: getDakarServiceDateKey(now),
      cooks,
    };
  }

  /** Techniciens actuellement en service (pour cibler un ordre de mission). */
  @Get('techniciens-en-service')
  @Roles(Role.DIRECTION, Role.RECEPTION)
  async techniciansInService() {
    const now = getStaffClockNow();
    const technicians = await this.dailyStaffService.getTechniciansInService(now);
    return {
      serviceDate: getDakarServiceDateKey(now),
      technicians,
    };
  }

  /** Alerte manuelle « Prévenir la réception » si aucun cuisinier n'est en service. */
  @Post('alerte-aucun-cuisinier')
  @Acces('restaurant', 'ECRITURE')
  @HttpCode(HttpStatus.OK)
  async alertNoCookInService(@Req() req: Request) {
    return this.dailyStaffService.notifyNoCookInService((req as any).user);
  }

  @Post('absences')
  @Roles(Role.RECEPTION, Role.DIRECTION)
  @HttpCode(HttpStatus.OK)
  async addAbsence(@Body() dto: StaffTargetUserDto, @Req() req: Request) {
    return this.dailyStaffService.addAbsence((req as any).user, dto, this.extractIp(req));
  }

  @Post('remplacants')
  @Roles(Role.RECEPTION, Role.DIRECTION)
  @HttpCode(HttpStatus.OK)
  async addReplacement(@Body() dto: DashboardReplacementDto, @Req() req: Request) {
    return this.dailyStaffService.addReplacement((req as any).user, dto, this.extractIp(req));
  }

  /** Modifie uniquement les heures d'un service pour une journée depuis l'accueil. */
  @Patch('services/:id/horaires')
  @Roles(Role.RECEPTION, Role.DIRECTION)
  @HttpCode(HttpStatus.OK)
  async updateShiftHours(
    @Param('id', new ParseUUIDPipe()) shiftId: string,
    @Body() dto: UpdateDayShiftHoursDto,
    @Req() req: Request,
  ) {
    return this.dailyStaffService.updateDayShiftHours(
      (req as any).user,
      shiftId,
      dto,
      this.extractIp(req),
    );
  }

  /** Déclaration « Je ne viendrai pas » : retire uniquement l'accès et alerte Réception/Direction. */
  @Post('indisponibilite')
  @AlwaysAvailable()
  @AllowDeferredRoles()
  @Roles(
    Role.DIRECTION,
    Role.RECEPTION,
    Role.CUISINIER,
    Role.CUISINE,
    Role.HOUSEKEEPING,
    Role.MAINTENANCE,
  )
  @HttpCode(HttpStatus.OK)
  async declareUnavailable(@Req() req: Request) {
    return this.dailyStaffService.declareUnavailable((req as any).user, this.extractIp(req));
  }

  @Post('fin-de-journee')
  @AllowDeferredRoles()
  @Roles(
    Role.DIRECTION,
    Role.RECEPTION,
    Role.CUISINIER,
    Role.CUISINE,
    Role.HOUSEKEEPING,
    Role.MAINTENANCE,
  )
  @HttpCode(HttpStatus.OK)
  async endMyDay(@Req() req: Request) {
    return this.dailyStaffService.endMyDay((req as any).user, this.extractIp(req));
  }

  @Post('chambres/:id/confier')
  @Roles(Role.RECEPTION, Role.DIRECTION)
  @HttpCode(HttpStatus.OK)
  async assignRoom(
    @Param('id', new ParseUUIDPipe()) roomId: string,
    @Body() dto: AssignHousekeepingRoomDto,
    @Req() req: Request,
  ) {
    return this.dailyStaffService.assignCleaningRoom(
      (req as any).user,
      roomId,
      dto.housekeeperId ?? null,
      this.extractIp(req),
    );
  }

  private extractIp(req: Request): string | undefined {
    return req.ip || req.socket?.remoteAddress || undefined;
  }
}
