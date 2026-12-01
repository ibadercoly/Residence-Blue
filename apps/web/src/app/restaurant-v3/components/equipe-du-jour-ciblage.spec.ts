import { RestaurantPosPageComponent } from './restaurant-pos-page.component';
import { DailyStaffService } from '../../core/services/daily-staff.service';
import { ReportInterventionModalComponent } from '../../shared/components/report-intervention-modal/report-intervention-modal.component';
import { RoomsComponent } from '../../features/rooms/rooms.component';
import { NOT_PLANNED_TODAY_MESSAGE, RoomInterventionStatus } from '@residence-blue/shared';

describe('Ciblage par personne & fin de journée (Commit 3)', () => {
  it('formate le suivi personnalisé POS et cible automatiquement le seul cuisinier en service', async () => {
    const pos = new RestaurantPosPageComponent();
    const sentPayloads: any[] = [];
    pos.service.submitOrder = jest.fn(async (payload) => {
      sentPayloads.push(payload);
      return true;
    }) as any;

    pos.service.products.set([
      {
        id: 'p1',
        name: 'Thiéboudienne',
        description: '',
        categoryId: 'c1',
        categoryName: 'Plats',
        priceFcfa: 4500,
        tags: [],
        allergens: [],
        prepTimeMinutes: 20,
        prepStation: 'CUISINE',
        availability: { type: 'ALWAYS' },
        options: [],
        vatRatePercent: 10,
        displayOrder: 1,
        status: 'AVAILABLE',
      },
    ]);

    const futureIso = new Date(Date.now() + 15 * 60_000).toISOString();
    const txt = pos.posOrderStatusText({
      id: 'ord-1',
      ticketNumber: '#CMD-1',
      serverName: 'Fatou',
      time: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      destinationType: 'TABLE',
      destinationValue: 'T2',
      destinationLabel: 'Table 2',
      status: 'IN_PREPARATION',
      priseEnChargeByName: 'Moussa Diallo',
      heureFinPrevue: futureIso,
      items: [{ id: 'i1', dishId: 'p1', name: 'Thiéboudienne', quantity: 1, prepStation: 'CUISINE' }],
    });
    expect(txt).toContain('Moussa Diallo prépare 1 Thiéboudienne');
    expect(txt).toContain('prête vers');

    pos.selectDestination('TABLE');
    pos.addProductToTicket(pos.service.products()[0]);
    pos.service.cooksInService.set([{ id: 'cook-moussa', fullName: 'Moussa Diallo' }]);
    await pos.submitTicket('SEND_TO_KITCHEN');
    expect(sentPayloads[0].targetUserId).toBe('cook-moussa');

    pos.addProductToTicket(pos.service.products()[0]);
    pos.service.cooksInService.set([
      { id: 'cook-moussa', fullName: 'Moussa Diallo' },
      { id: 'cook-awa', fullName: 'Awa Fall' },
    ]);
    pos.selectedCookId.set('');
    await pos.submitTicket('SEND_TO_KITCHEN');
    expect(sentPayloads[1].targetUserId).toBeUndefined();

    pos.addProductToTicket(pos.service.products()[0]);
    pos.selectedCookId.set('cook-awa');
    await pos.submitTicket('SEND_TO_KITCHEN');
    expect(sentPayloads[2].targetUserId).toBe('cook-awa');
  });

  it('DailyStaffService met à jour myStatus lors de fin de journée et charge les techniciens', async () => {
    const fakeAuth = {
      authenticatedFetch: jest.fn(async (url: string) => {
        if (url === '/api/equipe-du-jour/moi') {
          return new Response(
            JSON.stringify({
              serviceDate: '2026-12-01',
              weekday: 2,
              trade: 'CUISINE',
              status: 'EN_SERVICE',
              inService: true,
              message: null,
              activeTaskCount: 2,
            }),
            { status: 200 },
          );
        }
        if (url === '/api/equipe-du-jour/techniciens-en-service') {
          return new Response(
            JSON.stringify({
              serviceDate: '2026-12-01',
              technicians: [{ id: 'tech-1', fullName: 'Ibou Sarr' }],
            }),
            { status: 200 },
          );
        }
        if (url === '/api/equipe-du-jour/fin-de-journee') {
          return new Response(
            JSON.stringify({ ok: true, serviceDate: '2026-12-01', releasedOrders: 2 }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
      currentUser: () => ({ id: 'cook-1', role: 'CUISINE' }),
    };

    const dailyStaff = new DailyStaffService();
    (dailyStaff as unknown as { authService: unknown }).authService = fakeAuth;

    const myDay = await dailyStaff.getMyStatus();
    expect(myDay.activeTaskCount).toBe(2);
    expect(myDay.inService).toBe(true);

    const techs = await dailyStaff.loadTechniciansInService();
    expect(techs).toEqual([{ id: 'tech-1', fullName: 'Ibou Sarr' }]);

    const ended = await dailyStaff.endMyDay();
    expect(ended).toEqual({ ok: true, releasedOrders: 2 });
    expect(dailyStaff.myStatus()?.inService).toBe(false);
    expect(dailyStaff.myStatus()?.status).toBe('JOURNEE_TERMINEE');
    expect(dailyStaff.myStatus()?.message).toBe(NOT_PLANNED_TODAY_MESSAGE);
  });

  it('ReportInterventionModalComponent et RoomsComponent gèrent le technicien ciblé selon le rôle', () => {
    const modal = new ReportInterventionModalComponent();
    modal.selectedChoice.set('Climatisation');
    modal.details.set('Fait du bruit');
    modal.selectedTechnicianId.set('tech-2');

    const emitted: Array<{ description: string; targetUserId: string | null }> = [];
    modal.submittedWithTarget.subscribe((v) => emitted.push(v));

    modal.canSelectTechnician = false;
    modal.onSubmit();
    expect(emitted[0]).toEqual({
      description: 'Climatisation — Fait du bruit',
      targetUserId: null,
    });

    modal.canSelectTechnician = true;
    modal.onSubmit();
    expect(emitted[1]).toEqual({
      description: 'Climatisation — Fait du bruit',
      targetUserId: 'tech-2',
    });

    const protoRooms = Object.create(RoomsComponent.prototype) as RoomsComponent;
    (protoRooms as unknown as { approveTechSelection: any }).approveTechSelection = (() => {
      let state: Record<string, string> = {};
      const fn: any = () => state;
      fn.update = (updater: (prev: Record<string, string>) => Record<string, string>) => {
        state = updater(state);
      };
      return fn;
    })();

    const req = {
      id: 'int-1',
      roomId: 'r-1',
      reportedById: 'rec-1',
      issueDescription: 'Panne',
      status: RoomInterventionStatus.PENDING_DIRECTOR,
      targetUserId: 'tech-1',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    expect(protoRooms.getApproveTechId(req)).toBe('tech-1');
    protoRooms.setApproveTechId('int-1', 'tech-2');
    expect(protoRooms.getApproveTechId(req)).toBe('tech-2');
  });
});
