import {
  computeShiftDurationMinutes,
  computeShiftWindowMs,
  formatDurationHoursMinutes,
} from '../shifts';

describe('shifts — durées de service', () => {
  it('calcule une durée de journée normale', () => {
    expect(computeShiftDurationMinutes('08:00', '16:00')).toBe(480);
    expect(computeShiftDurationMinutes('08:30', '12:15')).toBe(225);
  });

  it('gère les services de nuit qui passent minuit', () => {
    expect(computeShiftDurationMinutes('23:00', '07:00')).toBe(480);
    expect(computeShiftDurationMinutes('22:30', '02:00')).toBe(210);
  });

  it('gère les services complets et le cas heureFin égale heureDebut', () => {
    expect(computeShiftDurationMinutes('00:00', '08:00')).toBe(480);
    // Un service de 24 h (garde exceptionnelle) est compté sur une journée pleine.
    expect(computeShiftDurationMinutes('08:00', '08:00')).toBe(1440);
  });

  it('refuse les horaires invalides', () => {
    expect(() => computeShiftDurationMinutes('8:00', '16:00')).toThrow(/Horaire invalide/);
    expect(() => computeShiftDurationMinutes('08:00', '24:00')).toThrow(/Horaire invalide/);
    expect(() => computeShiftDurationMinutes('08:00', '')).toThrow(/Horaire invalide/);
  });

  it('conserve la cohérence avec computeShiftWindowMs', () => {
    const window = computeShiftWindowMs('2026-12-14', '23:00', '07:00');
    expect(window.endMs - window.startMs).toBe(8 * 60 * 60 * 1000);
    const dayWindow = computeShiftWindowMs('2026-12-14', '08:00', '16:00');
    expect(dayWindow.endMs - dayWindow.startMs).toBe(8 * 60 * 60 * 1000);
  });
});

describe('shifts — formatage des durées', () => {
  it('formate en heures et minutes lisibles', () => {
    expect(formatDurationHoursMinutes(0)).toBe('0 h');
    expect(formatDurationHoursMinutes(480)).toBe('8 h');
    expect(formatDurationHoursMinutes(90)).toBe('1 h 30');
    expect(formatDurationHoursMinutes(1500)).toBe('25 h');
    expect(formatDurationHoursMinutes(59)).toBe('0 h 59');
  });

  it('borne les valeurs négatives et non finies', () => {
    expect(formatDurationHoursMinutes(-30)).toBe('0 h');
    expect(formatDurationHoursMinutes(Number.NaN)).toBe('0 h');
    expect(formatDurationHoursMinutes(Number.POSITIVE_INFINITY)).toBe('0 h');
  });
});
