import {
  NOT_PLANNED_TODAY_MESSAGE,
  SERVICE_FINISHED_MESSAGE,
  computeUserStaffDayStateFromShifts,
  evaluateShiftPresence,
} from '../daily-staff';

describe('Planning comme source de vérité — calculs horaires Dakar', () => {
  it('ouvre l’accès 15 minutes avant l’heure de début', () => {
    const shift = {
      id: 's1',
      date: '2026-12-02',
      heureDebut: '15:00',
      heureFin: '23:00',
      statut: 'PLANIFIE' as const,
      teamName: 'Soir',
    };

    const at1444 = evaluateShiftPresence(shift, new Date('2026-12-02T14:44:00.000Z'));
    expect(at1444.inServiceNow).toBe(false);
    expect(at1444.presenceStatus).toBe('ARRIVE_BIENTOT');
    expect(at1444.statusLabel).toBe('Arrive à 15:00');

    const at1445 = evaluateShiftPresence(shift, new Date('2026-12-02T14:45:00.000Z'));
    expect(at1445.inServiceNow).toBe(true);
    expect(at1445.presenceStatus).toBe('EN_SERVICE');
  });

  it('gère les services de nuit qui traversent minuit', () => {
    const nightShift = {
      id: 's-night',
      date: '2026-12-02',
      heureDebut: '22:00',
      heureFin: '06:00',
      statut: 'PLANIFIE' as const,
    };

    const stateAt0300NextDay = computeUserStaffDayStateFromShifts({
      shifts: [nightShift],
      now: new Date('2026-12-03T03:00:00.000Z'),
      activeTaskCount: 0,
    });
    expect(stateAt0300NextDay.inService).toBe(true);
    expect(stateAt0300NextDay.inServiceForNew).toBe(true);

    const stateAt0610NextDay = computeUserStaffDayStateFromShifts({
      shifts: [nightShift],
      now: new Date('2026-12-03T06:10:00.000Z'),
      activeTaskCount: 0,
    });
    expect(stateAt0610NextDay.inService).toBe(false);
    expect(stateAt0610NextDay.status).toBe('JOURNEE_TERMINEE');
    expect(stateAt0610NextDay.message).toBe(SERVICE_FINISHED_MESSAGE);
  });

  it('maintient l’accès uniquement pour terminer les tâches commencées après l’heure de fin', () => {
    const morningShift = {
      id: 's-matin',
      date: '2026-12-02',
      heureDebut: '08:00',
      heureFin: '16:00',
      statut: 'PLANIFIE' as const,
    };

    const withActiveOrder = computeUserStaffDayStateFromShifts({
      shifts: [morningShift],
      now: new Date('2026-12-02T16:05:00.000Z'),
      activeTaskCount: 1,
    });
    expect(withActiveOrder.inService).toBe(true);
    expect(withActiveOrder.inServiceForNew).toBe(false);
    expect(withActiveOrder.finishingAssignedTasks).toBe(true);

    const afterFinishing = computeUserStaffDayStateFromShifts({
      shifts: [morningShift],
      now: new Date('2026-12-02T16:10:00.000Z'),
      activeTaskCount: 0,
    });
    expect(afterFinishing.inService).toBe(false);
    expect(afterFinishing.finishingAssignedTasks).toBe(false);
    expect(afterFinishing.status).toBe('JOURNEE_TERMINEE');
  });

  it('exclut les services ABSENT et affiche le message exact quand non prévu', () => {
    const absentShift = {
      id: 's-abs',
      date: '2026-12-02',
      heureDebut: '08:00',
      heureFin: '16:00',
      statut: 'ABSENT' as const,
    };
    const state = computeUserStaffDayStateFromShifts({
      shifts: [absentShift],
      now: new Date('2026-12-02T10:00:00.000Z'),
      activeTaskCount: 0,
    });
    expect(state.inService).toBe(false);
    expect(state.status).toBe('ABSENT');
    expect(state.message).toBe(NOT_PLANNED_TODAY_MESSAGE);
  });
});
