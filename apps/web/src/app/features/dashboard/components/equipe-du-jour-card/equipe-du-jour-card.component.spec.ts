import {
  computeUserStaffDayStateFromShifts,
  deriveShiftTeamLabel,
  evaluateShiftPresence,
  getDakarServiceDateKey,
} from '@residence-blue/shared';
import { DailyStaffService } from '../../../../core/services/daily-staff.service';
import { EquipeDuJourCardComponent } from './equipe-du-jour-card.component';

describe('EquipeDuJourCardComponent & DailyStaffService', () => {
  it('formate l’en-tête, les icônes métier et la visibilité de modification des créneaux', () => {
    const proto = EquipeDuJourCardComponent.prototype;
    expect(proto.tradeIcon('CUISINE')).toBe('restaurant');
    expect(proto.tradeIcon('MENAGE')).toBe('cleaning_services');
    expect(proto.tradeIcon('TECHNIQUE')).toBe('build');
    expect(proto.tradeToFilterRole('CUISINE')).toBe('CUISINIER');
    expect(proto.tradeToFilterRole('MENAGE')).toBe('HOUSEKEEPING');
    expect(proto.tradeToFilterRole('TECHNIQUE')).toBe('MAINTENANCE');

    expect(
      proto.canModifyShiftRow({
        shiftId: 's1',
        employeeId: 'e1',
        employeeName: 'Astou',
        trade: 'CUISINE',
        date: '2026-12-02',
        teamLabel: 'Matin',
        heureDebut: '08:00',
        heureFin: '16:00',
        shiftStatut: 'PLANIFIE',
        presenceStatus: 'EN_SERVICE',
        statusLabel: 'En service',
        inService: true,
        isReplacement: false,
      }),
    ).toBe(true);

    expect(
      proto.canModifyShiftRow({
        shiftId: 's2',
        employeeId: 'e2',
        employeeName: 'Bamba',
        trade: 'CUISINE',
        date: '2026-12-02',
        teamLabel: 'Soir',
        heureDebut: '15:00',
        heureFin: '23:00',
        shiftStatut: 'ABSENT',
        presenceStatus: 'ABSENT',
        statusLabel: 'Absent',
        inService: false,
        isReplacement: false,
      }),
    ).toBe(false);
  });

  it('évalue la présence, les noms d’équipe et la marge 15 minutes depuis Planning', () => {
    expect(getDakarServiceDateKey(new Date('2026-12-02T03:59:00.000Z'))).toBe('2026-12-02');
    expect(deriveShiftTeamLabel({ heureDebut: '08:00', heureFin: '16:00' })).toBe('Matin');
    expect(deriveShiftTeamLabel({ heureDebut: '15:00', heureFin: '23:00' })).toBe('Soir');
    expect(deriveShiftTeamLabel({ heureDebut: '22:00', heureFin: '06:00' })).toBe('Nuit');

    const ev = evaluateShiftPresence(
      {
        id: 's-15h',
        date: '2026-12-02',
        heureDebut: '15:00',
        heureFin: '23:00',
        statut: 'PLANIFIE',
        teamName: 'Soir',
      },
      new Date('2026-12-02T10:00:00.000Z'),
    );
    expect(ev.presenceStatus).toBe('ARRIVE_BIENTOT');
    expect(ev.statusLabel).toBe('Arrive à 15:00');
    expect(ev.inServiceNow).toBe(false);

    const statePassation = computeUserStaffDayStateFromShifts({
      shifts: [
        {
          id: 's-matin',
          date: '2026-12-02',
          heureDebut: '08:00',
          heureFin: '16:00',
          statut: 'PLANIFIE',
          teamName: 'Matin',
        },
      ],
      now: new Date('2026-12-02T15:30:00.000Z'),
    });
    expect(statePassation.inService).toBe(true);
    expect(statePassation.status).toBe('EN_SERVICE');
  });

  it('charge la carte Équipe du jour (aujourd’hui/demain), modifie heures et confirme double service', async () => {
    const calls: Array<{ url: string; method: string; body?: any }> = [];
    const fakeAuth = {
      authenticatedFetch: jest.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method || 'GET',
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        if (url.startsWith('/api/equipe-du-jour?day=tomorrow') || url === '/api/equipe-du-jour') {
          return new Response(
            JSON.stringify({
              dayMode: url.includes('tomorrow') ? 'tomorrow' : 'today',
              serviceDate: url.includes('tomorrow') ? '2026-12-03' : '2026-12-02',
              todayDate: '2026-12-02',
              tomorrowDate: '2026-12-03',
              weekday: 3,
              currentTimeDakar: '10:00',
              groups: [],
              alerts: [],
              cleaningRooms: [],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/equipe-du-jour/remplacants' && !JSON.parse(String(init?.body || '{}')).confirmDoubleShift) {
          return new Response(
            JSON.stringify({
              code: 'DOUBLE_SHIFT_CONFIRM_REQUIRED',
              message: 'Astou travaille déjà ce soir : double service. Continuer ?',
            }),
            { status: 409 },
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
      currentUser: () => ({ id: 'dir-1', role: 'DIRECTION' }),
    };

    const service = new DailyStaffService();
    (service as unknown as { authService: unknown }).authService = fakeAuth;

    await service.loadOverview('today');
    expect(service.overview()?.serviceDate).toBe('2026-12-02');

    await service.loadOverview('tomorrow');
    expect(service.overview()?.serviceDate).toBe('2026-12-03');

    const conflict = await service.addReplacement({ userId: 'cook-2' });
    expect(conflict.requiresConfirmation).toBe(true);
    expect(conflict.confirmationMessage).toContain('double service');

    const confirmed = await service.addReplacement({
      userId: 'cook-2',
      confirmDoubleShift: true,
    });
    expect(confirmed.ok).toBe(true);

    await service.updateDayShiftHours('shift-1', { heureDebut: '09:00', heureFin: '17:00' });
    expect(calls.some((c) => c.url === '/api/equipe-du-jour/services/shift-1/horaires')).toBe(true);
  });
});
