import { ReservationStatus } from '@prisma/client';
import { ReservationsService } from './reservations.service';

/**
 * BUG-042 : plus aucune date de démonstration codée en dur.
 * Seul le départ du jour réel donne le statut « Départ aujourd'hui ».
 */
describe('ReservationsService.toUiStatus (BUG-042)', () => {
  const service = new ReservationsService({} as never);
  const toUiStatus = (status: ReservationStatus, checkOut: Date) =>
    (service as unknown as { toUiStatus: (s: ReservationStatus, d: Date) => { status: string } }).toUiStatus(
      status,
      checkOut,
    );

  it("renvoie DEPART_AUJ uniquement si le départ est aujourd'hui", () => {
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    expect(toUiStatus(ReservationStatus.CHECKED_IN, today).status).toBe('DEPART_AUJ');
  });

  it('ne traite plus le 2026-11-10 comme un départ du jour', () => {
    const demoDate = new Date('2026-11-10T00:00:00.000Z');
    const todayIso = new Date().toISOString().slice(0, 10);
    const expected = todayIso === '2026-11-10' ? 'DEPART_AUJ' : 'EN_SEJOUR';
    expect(toUiStatus(ReservationStatus.CHECKED_IN, demoDate).status).toBe(expected);
  });
});
