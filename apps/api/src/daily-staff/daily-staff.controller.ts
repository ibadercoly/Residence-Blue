import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { getDakarServiceDateKey, Role } from '@residence-blue/shared';
import { Acces } from '../common/decorators/acces.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AlwaysAvailable } from '../common/decorators/always-available.decorator';
import { DailyStaffService } from './daily-staff.service';
import { AssignHousekeepingRoomDto, StaffTargetUserDto } from './dto/daily-staff.dto';

@Controller('equipe-du-jour')
export class DailyStaffController {
  constructor(private readonly dailyStaffService: DailyStaffService) {}

  /** État de service du compte connecté (tous les métiers). */
  @Get('moi')
  @AlwaysAvailable()
  @Acces({ allowAuthenticated: true })
  async myStatus(@Req() req: Request) {
    return this.dailyStaffService.getMyStatus((req as any).user);
  }

  /** Carte « Équipe du jour » : réservée à la réception et à la direction. */
  @Get()
  @Roles(Role.RECEPTION, Role.DIRECTION)
  @Acces({ anyScreens: [{ screen: 'accueil', level: 'LECTURE' }] })
  async overview() {
    return this.dailyStaffService.getOverview();
  }

  /** Cuisiniers actuellement en service (pour le choix « Pour : » à la prise de commande). */
  @Get('cuisiniers-en-service')
  @Acces('restaurant', 'LECTURE')
  async cooksInService() {
    const now = new Date();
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
    const now = new Date();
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
    const actor = (req as any).user;
    return this.dailyStaffService.addAbsence(actor, dto.userId, this.extractIp(req));
  }

  @Post('remplacants')
  @Roles(Role.RECEPTION, Role.DIRECTION)
  @HttpCode(HttpStatus.OK)
  async addReplacement(@Body() dto: StaffTargetUserDto, @Req() req: Request) {
    const actor = (req as any).user;
    return this.dailyStaffService.addReplacement(actor, dto.userId, this.extractIp(req));
  }

  @Post('fin-de-journee')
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
