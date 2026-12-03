import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { ReservationsService } from './reservations.service';
import { CreateReservationDto, UpdateReservationDto } from './dto/reservation.dto';
import { Acces } from '../common/decorators/acces.decorator';
import { Role, hasSpecialPermission } from '@residence-blue/shared';
import { maskAmountsInPayload } from '../common/utils/mask-amounts.util';

@Controller('reservations')
export class ReservationsController {
  constructor(private readonly reservationsService: ReservationsService) {}

  private maybeMask<T>(req: Request | undefined, payload: T): T {
    const user = (req as any)?.user;
    return hasSpecialPermission(user, 'voir_montants')
      ? payload
      : maskAmountsInPayload(payload);
  }

  @Get()
  @Acces('planning', 'LECTURE')
  async findAll(@Req() req: Request) {
    const list = await this.reservationsService.findAll();
    return this.maybeMask(req, list);
  }

  @Get(':id')
  @Acces('planning', 'LECTURE')
  async findOne(@Param('id') id: string, @Req() req: Request) {
    const res = await this.reservationsService.findOne(id);
    return this.maybeMask(req, res);
  }

  @Post()
  @Acces('planning', 'ECRITURE')
  async create(
    @Body() dto: CreateReservationDto,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Req() req?: Request,
  ) {
    const user = (req as any)?.user;
    const ip = req?.ip || req?.socket?.remoteAddress || undefined;
    const created = await this.reservationsService.create(dto, {
      idempotencyKey,
      actorRole: user?.role || Role.RECEPTION,
      actorUser: user,
      userId: user?.id,
      actorName: user?.fullName,
      ip,
    });
    return this.maybeMask(req, created);
  }

  @Patch(':id')
  @Acces('planning', 'ECRITURE')
  async update(@Param('id') id: string, @Body() dto: UpdateReservationDto, @Req() req: Request) {
    const user = (req as any)?.user;
    const updated = await this.reservationsService.update(id, dto, {
      role: user?.role,
      isPrimaryAdmin: Boolean(user?.isPrimaryAdmin),
      specialPermissions: user?.specialPermissions ?? null,
    });
    return this.maybeMask(req, updated);
  }

  @Post(':id/check-in')
  @Acces('planning', 'ECRITURE')
  @HttpCode(HttpStatus.OK)
  async checkIn(@Param('id') id: string, @Req() req: Request) {
    const res = await this.reservationsService.checkIn(id);
    return this.maybeMask(req, res);
  }

  @Post(':id/check-out')
  @Acces('planning', 'ECRITURE')
  @HttpCode(HttpStatus.OK)
  async checkOut(@Param('id') id: string, @Req() req: Request) {
    const user = (req as any)?.user;
    const res = await this.reservationsService.checkOut(id, {
      role: user?.role,
      isPrimaryAdmin: Boolean(user?.isPrimaryAdmin),
      specialPermissions: user?.specialPermissions ?? null,
    });
    return this.maybeMask(req, res);
  }

  @Post(':id/cancel')
  @Acces({ screen: 'planning', level: 'ECRITURE', specialPermission: 'annuler_commande_ou_reservation' })
  @HttpCode(HttpStatus.OK)
  async cancel(@Param('id') id: string, @Req() req: Request) {
    const res = await this.reservationsService.cancel(id);
    return this.maybeMask(req, res);
  }

  @Delete(':id')
  @Acces({ directorOnly: true })
  @HttpCode(HttpStatus.OK)
  async remove(@Param('id') id: string) {
    return this.reservationsService.remove(id);
  }
}
