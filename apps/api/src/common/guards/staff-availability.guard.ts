import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NOT_PLANNED_TODAY_MESSAGE } from '@residence-blue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ALWAYS_AVAILABLE_KEY } from '../decorators/always-available.decorator';
import {
  getStaffClockNow,
  loadStaffDayState,
  resolveStaffTrade,
} from '../../daily-staff/staff-day.util';

/**
 * Ferme l'accès aux comptes de service (Cuisine, Technique, Ménage) qui ne sont
 * pas prévus maintenant. Le serveur recalcule l'état à chaque requête à partir
 * du Planning de l'équipe et de l'heure de Dakar : aucun état envoyé par le
 * navigateur n'est accepté. La direction et la réception ne sont jamais concernées.
 */
@Injectable()
export class StaffAvailabilityGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;

    const alwaysAvailable = this.reflector.getAllAndOverride<boolean>(
      ALWAYS_AVAILABLE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (alwaysAvailable) return true;

    const request = context.switchToHttp().getRequest();
    const user = request?.user;
    if (!user?.id) return true;

    const trade = resolveStaffTrade(user);
    if (!trade) return true;

    const state = await loadStaffDayState(this.prisma, user.id, getStaffClockNow());
    if (state && !state.inService) {
      throw new ForbiddenException(NOT_PLANNED_TODAY_MESSAGE);
    }
    return true;
  }
}
