import {
  WorkShiftDto,
  doShiftWindowsOverlap,
  isShiftReminderWindowDakar,
} from '@residence-blue/shared';
import { PlanningPersonnelPageComponent } from './planning-personnel-page.component';

describe('PlanningPersonnelPageComponent & Shifts helpers', () => {
  it('associe toujours une icône et un libellé français à chaque statut de shift', () => {
    const proto = PlanningPersonnelPageComponent.prototype;
    expect(proto.statusIcon('PLANIFIE')).toBe('check_circle');
    expect(proto.statusLabel('PLANIFIE')).toBe('Planifié');
    expect(proto.statusIcon('ABSENT')).toBe('person_off');
    expect(proto.statusLabel('ABSENT')).toBe('Absent');
    expect(proto.statusIcon('REMPLACE')).toBe('swap_horiz');
    expect(proto.statusLabel('REMPLACE')).toBe('Remplacé');

    expect(proto.shiftCardClass('PLANIFIE')).toContain('bg-emerald-50');
    expect(proto.compactStatusBadgeClass('PLANIFIE')).toContain('bg-emerald-100');

    expect(proto.replacementIcon('EN_ATTENTE_COLLEGUE')).toBe('hourglass_empty');
    expect(proto.replacementLabel('EN_ATTENTE_DIRECTION')).toBe('En attente de la Direction');
  });

  it('formate la plage de semaine lisiblement en français', () => {
    const proto = PlanningPersonnelPageComponent.prototype;
    expect(proto.formatWeekRangeLabel('2026-11-30')).toBe('Semaine du 30 nov. au 06 déc.');
  });

  it('autorise le bouton Je ne peux pas venir uniquement sur un shift futur PLANIFIE sans demande en cours', () => {
    const proto = PlanningPersonnelPageComponent.prototype;
    const baseShift: WorkShiftDto = {
      id: 'shift-1',
      employeeId: 'cook-1',
      date: '2099-01-05',
      heureDebut: '08:00',
      heureFin: '16:00',
      statut: 'PLANIFIE',
      createdAt: '2026-12-01T00:00:00.000Z',
      replacementRequests: [],
    };
    expect(proto.canRequestReplacement(baseShift)).toBe(true);

    expect(
      proto.canRequestReplacement({
        ...baseShift,
        statut: 'REMPLACE',
      }),
    ).toBe(false);

    expect(
      proto.canRequestReplacement({
        ...baseShift,
        replacementRequests: [
          {
            id: 'req-1',
            shiftId: 'shift-1',
            demandeurId: 'cook-1',
            remplacantId: 'cook-2',
            motif: 'Motif',
            statut: 'EN_ATTENTE_COLLEGUE',
            createdAt: '2026-12-01T00:00:00.000Z',
          },
        ],
      }),
    ).toBe(false);
  });

  it('détecte les chevauchements horaires y compris après minuit et la fenêtre 20h Dakar', () => {
    expect(
      doShiftWindowsOverlap(
        { date: '2026-12-05', heureDebut: '23:00', heureFin: '07:00' },
        { date: '2026-12-06', heureDebut: '06:00', heureFin: '10:00' },
      ),
    ).toBe(true);

    expect(
      doShiftWindowsOverlap(
        { date: '2026-12-05', heureDebut: '23:00', heureFin: '07:00' },
        { date: '2026-12-06', heureDebut: '08:00', heureFin: '16:00' },
      ),
    ).toBe(false);

    expect(isShiftReminderWindowDakar(new Date('2026-12-01T19:59:00.000Z'))).toBe(false);
    expect(isShiftReminderWindowDakar(new Date('2026-12-01T20:00:00.000Z'))).toBe(true);
  });
});
