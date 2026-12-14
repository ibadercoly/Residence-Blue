import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Role } from '@residence-blue/shared';
import { Acces } from '../common/decorators/acces.decorator';
import { AlwaysAvailable } from '../common/decorators/always-available.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { NotificationsService } from '../notifications/notifications.service';
import {
  CreateReplacementDto,
  CreateShiftDto,
  ListShiftsQueryDto,
  RefuseReplacementDto,
  UpdateShiftDto,
} from './dto/shifts.dto';
import { StaffHoursExportQueryDto } from './dto/staff-hours-export.dto';
import { ShiftsService } from './shifts.service';
import { StaffHoursExportService } from './staff-hours-export.service';

@Controller('shifts')
@AlwaysAvailable()
export class ShiftsController {
  constructor(
    private readonly shiftsService: ShiftsService,
    private readonly notifications: NotificationsService,
    private readonly staffHoursExport: StaffHoursExportService,
  ) {}

  private extractIp(req: Request): string | null {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      return forwarded.split(',')[0].trim();
    }
    return req.ip || null;
  }

  /**
   * Export PDF des heures du personnel sur une période (DIRECTION uniquement).
   * `from` et `to` sont obligatoires (YYYY-MM-DD, 31 jours maximum).
   */
  @Get('staff-hours/export')
  @Roles(Role.DIRECTION)
  async exportStaffHoursPdf(
    @Query() query: StaffHoursExportQueryDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const user = (req as any)?.user as
      | { id?: string; role?: string }
      | undefined;
    const file = await this.staffHoursExport.generatePdf(query, {
      userId: user?.id,
      actorRole: user?.role,
      ip: this.extractIp(req) || undefined,
    });

    // Même convention que les exports Rapports : fetch() en octet-stream évite
    // l'interception de l'en-tête `attachment` par les gestionnaires de téléchargement.
    const rawStreamMode = req.headers?.accept === 'application/octet-stream';
    res.setHeader('Content-Type', rawStreamMode ? 'application/octet-stream' : file.contentType);
    if (rawStreamMode) {
      res.setHeader('X-Export-Filename', file.fileName);
    } else {
      res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    }
    res.setHeader('Content-Length', String(file.buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.buffer);
  }

  /** Liste des horaires types actifs (lecture pour tous les rôles actifs). */
  @Get('templates')
  @Acces({ allowAuthenticated: true })
  async listTemplates() {
    return this.shiftsService.listTemplates();
  }

  /** Employés actifs pour la planification (Direction) ou collègues du même poste. */
  @Get('employees')
  @Acces({ allowAuthenticated: true })
  async listEmployees(@Req() req: Request, @Query('sameRole') sameRole?: string) {
    return this.shiftsService.listEmployees((req as any).user, sameRole === 'true');
  }

  /** Notifications de planning destinées à l'employé connecté ou à la Direction. */
  @Get('notifications')
  @Acces({ allowAuthenticated: true })
  async listMyShiftNotifications(@Req() req: Request) {
    return this.notifications.listShiftNotificationsForUser((req as any).user);
  }

  /** Services à venir (aujourd'hui + 7 jours) et demandes de remplacement de l'employé connecté. */
  @Get('my-shifts')
  @Acces({ allowAuthenticated: true })
  async listMyShifts(@Req() req: Request) {
    return this.shiftsService.listMyShifts((req as any).user);
  }

  /** Demandes de remplacement en attente de validation par la Direction. */
  @Get('replacements/pending')
  @Roles(Role.DIRECTION)
  async listPendingReplacements(@Req() req: Request) {
    return this.shiftsService.listPendingReplacementsForDirection((req as any).user);
  }

  /** Acceptation du remplacement par le collègue proposé -> EN_ATTENTE_DIRECTION. */
  @Post('replacements/:id/accept')
  @Acces({ allowAuthenticated: true })
  @HttpCode(HttpStatus.OK)
  async acceptReplacement(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.shiftsService.acceptReplacement((req as any).user, id, this.extractIp(req));
  }

  /** Refus du remplacement par le collègue proposé -> REFUSE avec motif. */
  @Post('replacements/:id/refuse')
  @Acces({ allowAuthenticated: true })
  @HttpCode(HttpStatus.OK)
  async refuseReplacement(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefuseReplacementDto,
    @Req() req: Request,
  ) {
    return this.shiftsService.refuseReplacement(
      (req as any).user,
      id,
      dto,
      this.extractIp(req),
    );
  }

  /** Validation finale du remplacement par la Direction -> réassignation du shift à B. */
  @Post('replacements/:id/approve')
  @Roles(Role.DIRECTION)
  @HttpCode(HttpStatus.OK)
  async approveReplacement(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.shiftsService.approveReplacement(
      (req as any).user,
      id,
      this.extractIp(req),
    );
  }

  /** Refus du remplacement par la Direction -> REFUSE avec motif. */
  @Post('replacements/:id/reject')
  @Roles(Role.DIRECTION)
  @HttpCode(HttpStatus.OK)
  async rejectReplacement(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefuseReplacementDto,
    @Req() req: Request,
  ) {
    return this.shiftsService.rejectReplacement(
      (req as any).user,
      id,
      dto,
      this.extractIp(req),
    );
  }

  /** Liste les shifts du jour ou d'une plage de dates (lecture pour tous les rôles actifs). */
  @Get()
  @Acces({ allowAuthenticated: true })
  async listShifts(@Query() query: ListShiftsQueryDto) {
    return this.shiftsService.listShifts(query);
  }

  /** Création d'un shift planifié (DIRECTION uniquement). */
  @Post()
  @Roles(Role.DIRECTION)
  async createShift(@Body() dto: CreateShiftDto, @Req() req: Request) {
    return this.shiftsService.createShift((req as any).user, dto, this.extractIp(req));
  }

  /** Demande de remplacement par l'employé propriétaire du shift -> EN_ATTENTE_COLLEGUE. */
  @Post(':id/replacement')
  @Acces({ allowAuthenticated: true })
  async requestReplacement(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReplacementDto,
    @Req() req: Request,
  ) {
    return this.shiftsService.requestReplacement(
      (req as any).user,
      id,
      dto,
      this.extractIp(req),
    );
  }

  /** Marque un shift comme ABSENT si personne n'a remplacé (DIRECTION uniquement). */
  @Post(':id/absent')
  @Roles(Role.DIRECTION)
  @HttpCode(HttpStatus.OK)
  async markAbsent(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.shiftsService.markAbsent((req as any).user, id, this.extractIp(req));
  }

  /** Modification libre des horaires ou du statut d'un shift (DIRECTION uniquement). */
  @Patch(':id')
  @Roles(Role.DIRECTION)
  async updateShift(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShiftDto,
    @Req() req: Request,
  ) {
    return this.shiftsService.updateShift((req as any).user, id, dto, this.extractIp(req));
  }

  /** Suppression/annulation d'un shift planifié (DIRECTION uniquement). */
  @Delete(':id')
  @Roles(Role.DIRECTION)
  async deleteShift(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.shiftsService.deleteShift((req as any).user, id, this.extractIp(req));
  }
}
