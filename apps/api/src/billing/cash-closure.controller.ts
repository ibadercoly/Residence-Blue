import { Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Post, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { isDirectorAccount, hasSpecialPermission } from '@residence-blue/shared';
import { Acces } from '../common/decorators/acces.decorator';
import { maskAmountsInPayload } from '../common/utils/mask-amounts.util';
import { CashClosureService } from './cash-closure.service';
import { CreateCashClosureDto } from './dto/cash-closure.dto';

@Controller('billing/cash-closure')
export class CashClosureController {
  constructor(private readonly cashClosureService: CashClosureService) {}

  /** BUG-033 : migré sur @Acces (plus de @Roles ignorant les droits fins facturation). */
  @Get('today')
  @Acces('facturation', 'LECTURE')
  async getTodayStatus(@Req() req: Request) {
    const user = (req as any)?.user;
    const data = await this.cashClosureService.getTodayStatus();
    return hasSpecialPermission(user, 'voir_montants') ? data : maskAmountsInPayload(data);
  }

  /** BUG-033 : migré sur @Acces (droit facturation + voir_montants requis). */
  @Post()
  @Acces('facturation', 'ECRITURE')
  @HttpCode(HttpStatus.CREATED)
  async createClosure(@Body() dto: CreateCashClosureDto, @Req() req: Request) {
    const user = (req as any)?.user as
      | { id?: string; fullName?: string; role?: string; isPrimaryAdmin?: boolean }
      | undefined;
    // Clôture de caisse : DIRECTION ou RECEPTION (les autres profils n'ont pas de caisse à clore).
    if (!isDirectorAccount(user ?? {}) && user?.role !== 'RECEPTION') {
      throw new ForbiddenException('Clôture de caisse non autorisée pour ce rôle.');
    }
    const ip = req?.ip || req?.socket?.remoteAddress || undefined;

    const created = await this.cashClosureService.createCashClosure(dto, {
      id: user?.id || '',
      fullName: user?.fullName || `Opérateur (${user?.role || 'Inconnu'})`,
      role: user?.role || 'RECEPTION',
      ip,
    });
    return hasSpecialPermission(user, 'voir_montants') ? created : maskAmountsInPayload(created);
  }

  /** BUG-033 : migré sur @Acces (historique clôtures, restriction conservée). */
  @Get('history')
  @Acces('facturation', 'LECTURE')
  async getHistory(@Query('limit') limitRaw: string | undefined, @Req() req: Request) {
    const user = (req as any)?.user;
    // Historique réservé à la DIRECTION et au COMPTABLE.
    if (!isDirectorAccount(user) && user?.role !== 'COMPTABLE') {
      throw new ForbiddenException('Historique des clôtures réservé.');
    }
    const parsed = limitRaw ? Number(limitRaw) : 50;
    const limit = Number.isFinite(parsed) ? parsed : 50;
    const data = await this.cashClosureService.getHistory(limit);
    return hasSpecialPermission(user, 'voir_montants') ? data : maskAmountsInPayload(data);
  }
}
