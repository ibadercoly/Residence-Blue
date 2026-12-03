import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { hasSpecialPermission } from '@residence-blue/shared';
import { Acces } from '../common/decorators/acces.decorator';
import { maskAmountsInPayload } from '../common/utils/mask-amounts.util';
import { SeminarService } from './seminar.service';
import {
  CancelSeminarBookingDto,
  CreateSeminarBookingDto,
  ListSeminarBookingsQueryDto,
  SeminarQuoteQueryDto,
  UpdateSeminarBookingDto,
} from './dto/seminar.dto';

@Controller('seminar-bookings')
export class SeminarController {
  constructor(private readonly seminarService: SeminarService) {}

  private extractActor(req: Request) {
    const user = (req as any)?.user;
    return {
      user,
      userId: user?.id || null,
      actorName: user?.fullName || user?.email || null,
      actorRole: user?.role || null,
      ip: req?.ip || req?.socket?.remoteAddress || null,
    };
  }

  @Get('catalog')
  @Acces('planning', 'LECTURE')
  getCatalog(@Req() req: Request) {
    return this.seminarService.getCatalogPrices((req as any)?.user);
  }

  @Get('kitchen/today')
  @Acces('cuisine', 'LECTURE')
  getKitchenToday() {
    return this.seminarService.getKitchenToday();
  }

  @Get('accueil/today')
  @Acces('accueil', 'LECTURE')
  getAccueilToday(@Req() req: Request) {
    return this.seminarService.getAccueilToday((req as any)?.user);
  }

  @Get('quote')
  @Acces('planning', 'LECTURE')
  getQuote(@Query() query: SeminarQuoteQueryDto, @Req() req: Request) {
    return this.seminarService.quote(query, (req as any)?.user);
  }

  @Get()
  @Acces('planning', 'LECTURE')
  list(@Query() query: ListSeminarBookingsQueryDto, @Req() req: Request) {
    return this.seminarService.list(query, (req as any)?.user);
  }

  @Get(':id')
  @Acces('planning', 'LECTURE')
  findOne(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.seminarService.findOne(id, (req as any)?.user);
  }

  @Post()
  @Acces('planning', 'ECRITURE')
  create(@Body() dto: CreateSeminarBookingDto, @Req() req: Request) {
    return this.seminarService.create(dto, this.extractActor(req));
  }

  @Patch(':id')
  @Acces('planning', 'ECRITURE')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSeminarBookingDto,
    @Req() req: Request,
  ) {
    return this.seminarService.update(id, dto, this.extractActor(req));
  }

  @Post(':id/confirm')
  @Acces('planning', 'ECRITURE')
  @HttpCode(HttpStatus.OK)
  confirm(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.seminarService.confirm(id, this.extractActor(req));
  }

  @Post(':id/cancel')
  @Acces({
    screen: 'planning',
    level: 'ECRITURE',
    specialPermission: 'annuler_commande_ou_reservation',
  })
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelSeminarBookingDto,
    @Req() req: Request,
  ) {
    return this.seminarService.cancel(id, dto, this.extractActor(req));
  }

  @Post(':id/invoice')
  @Acces({
    allScreens: [
      { screen: 'planning', level: 'ECRITURE' },
      { screen: 'facturation', level: 'ECRITURE' },
    ],
  })
  @HttpCode(HttpStatus.CREATED)
  async createInvoice(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    const user = (req as any)?.user;
    const res = await this.seminarService.invoiceBooking(id, this.extractActor(req));
    return hasSpecialPermission(user, 'voir_montants') ? res : maskAmountsInPayload(res);
  }
}
