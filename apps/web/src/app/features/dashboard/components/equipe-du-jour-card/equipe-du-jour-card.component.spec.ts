import {
  DailyStaffMemberDto,
  computeUserStaffDayStateFromShifts,
  getDakarServiceDateKey,
} from '@residence-blue/shared';
import { DailyStaffService } from '../../../../core/services/daily-staff.service';
import { EquipeDuJourCardComponent } from './equipe-du-jour-card.component';

describe('EquipeDuJourCardComponent & DailyStaffService', () => {
  it('affiche les messages orange et filtre les remplaçants disponibles', () => {
    const proto = EquipeDuJourCardComponent.prototype;
    expect(proto.emptyTradeMessage('CUISINE')).toBe("Personne n'est en service en cuisine");
    expect(proto.emptyTradeMessage('TECHNIQUE')).toBe("Personne n'est en service en technique");
    expect(proto.emptyTradeMessage('MENAGE')).toBe("Personne n'est en service en ménage");

    const members: DailyStaffMemberDto[] = [
      {
        id: '1',
        fullName: 'Moussa Diallo',
        email: 'moussa@residenceblue.sn',
        jobTitle: 'Cuisinier',
        trade: 'CUISINE',
        workDays: [1, 3, 5],
        status: 'EN_SERVICE',
        statusLabel: 'En service',
        inService: true,
        exception: null,
      },
      {
        id: '2',
        fullName: 'Halima Ndiaye',
        email: 'halima@residenceblue.sn',
        jobTitle: 'Cuisinière',
        trade: 'CUISINE',
        workDays: [],
        status: 'REPOS',
        statusLabel: 'Repos',
        inService: false,
        exception: null,
      },
      {
        id: '3',
        fullName: 'Cheikh Sow',
        email: 'cheikh@residenceblue.sn',
        jobTitle: 'Cuisinier',
        trade: 'CUISINE',
        workDays: [2],
        status: 'ABSENT',
        statusLabel: "Absent aujourd'hui",
        inService: false,
        exception: null,
      },
    ];

    expect(proto.workDaysLabel(members[0])).toBe('Lun · Mer · Ven');
    expect(proto.replacementCandidates(members).map((m) => m.id)).toEqual(['2']);
  });

  it('calcule la date calendaire Dakar et les priorités de service depuis Planning', () => {
    expect(getDakarServiceDateKey(new Date('2026-12-01T03:59:00.000Z'))).toBe('2026-12-01');
    expect(getDakarServiceDateKey(new Date('2026-12-01T23:59:00.000Z'))).toBe('2026-12-01');

    expect(
      computeUserStaffDayStateFromShifts({
        shifts: [],
        now: new Date('2026-12-01T10:00:00.000Z'),
      }).status,
    ).toBe('REPOS');
    expect(
      computeUserStaffDayStateFromShifts({
        shifts: [
          {
            id: 's-rep',
            date: '2026-12-01',
            heureDebut: '08:00',
            heureFin: '16:00',
            statut: 'PLANIFIE',
            isReplacement: true,
          },
        ],
        now: new Date('2026-12-01T10:00:00.000Z'),
      }).status,
    ).toBe('REMPLACANT');
    expect(
      computeUserStaffDayStateFromShifts({
        shifts: [
          {
            id: 's-abs',
            date: '2026-12-01',
            heureDebut: '08:00',
            heureFin: '16:00',
            statut: 'ABSENT',
          },
        ],
        now: new Date('2026-12-01T10:00:00.000Z'),
      }).status,
    ).toBe('ABSENT');
    expect(
      computeUserStaffDayStateFromShifts({
        shifts: [
          {
            id: 's-fin',
            date: '2026-12-01',
            heureDebut: '08:00',
            heureFin: '16:00',
            statut: 'TERMINE',
          },
        ],
        now: new Date('2026-12-01T10:00:00.000Z'),
      }).status,
    ).toBe('JOURNEE_TERMINEE');
  });

  it('charge la carte Équipe du jour et enregistre absence / remplacement côté serveur', async () => {
    const calls: string[] = [];
    const fakeAuth = {
      authenticatedFetch: jest.fn(async (url: string) => {
        calls.push(url);
        if (url === '/api/equipe-du-jour') {
          return new Response(
            JSON.stringify({
              serviceDate: '2026-12-01',
              weekday: 2,
              groups: [],
              cleaningRooms: [],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
      currentUser: () => ({ id: 'dir-1', role: 'DIRECTION' }),
    };

    const service = new DailyStaffService();
    (service as unknown as { authService: unknown }).authService = fakeAuth;

    await service.loadOverview();
    expect(service.overview()?.serviceDate).toBe('2026-12-01');
    await service.addAbsence('cook-1');
    await service.addReplacement('cook-2');
    expect(calls).toEqual([
      '/api/equipe-du-jour',
      '/api/equipe-du-jour/absences',
      '/api/equipe-du-jour',
      '/api/equipe-du-jour/remplacants',
      '/api/equipe-du-jour',
    ]);
  });
});
