import { RestaurantV3Service } from './restaurant-v3.service';
import { hasPotentialCardPan } from '../models/restaurant-v3.model';

describe('RestaurantV3Service', () => {
  let service: RestaurantV3Service;

  beforeEach(() => {
    service = new RestaurantV3Service();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('charge le catalogue et pagine les commandes par lots de 50', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          categories: [{ id: 'cat-1', name: 'Plats', displayOrder: 1, isArchived: false }],
          products: [
            {
              id: 'p1',
              name: 'Thiéboudienne',
              description: '',
              categoryId: 'cat-1',
              categoryName: 'Plats',
              priceFcfa: 4500,
              tags: [],
              allergens: [],
              prepTimeMinutes: 25,
              prepStation: 'CUISINE',
              availability: { type: 'ALWAYS' },
              options: [],
              vatRatePercent: 10,
              displayOrder: 1,
              status: 'AVAILABLE',
            },
          ],
          roomsInStay: [],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [],
          total: 52,
          offset: 0,
          limit: 50,
          hasMore: true,
        }),
      } as Response);

    await service.loadCatalog();
    await service.loadOrdersPage({ offset: 0, limit: 50 });

    expect(fetchMock).toHaveBeenCalledWith('/api/restaurant/catalog', expect.any(Object));
    expect(service.products()).toHaveLength(1);
    expect(service.ordersPage().hasMore).toBe(true);
    expect(service.ordersPage().total).toBe(52);
  });

  it('retourne conflict409=true et un message clair quand DELETE /products/:id répond 409', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ message: 'Historique présent : utiliser Désactiver.' }),
    } as Response);

    const res = await service.deleteProduct('prod-used');
    expect(res).toEqual({ ok: false, conflict409: true });
    expect(service.errorMessage()).toContain('Désactiver');
  });

  it('met en file locale hors ligne et bloque la saisie de PAN bancaire', async () => {
    expect(hasPotentialCardPan('4532 1234 5678 9012')).toBe(true);
    expect(hasPotentialCardPan('WAV-7788')).toBe(false);

    const enqueueMock = jest.fn(async () => ({} as any));
    (service as any).network = { isOnline: () => false };
    (service as any).outbox = { enqueue: enqueueMock, syncOutbox: jest.fn(async () => {}) };

    const cardRejected = await service.submitOrder({
      ticketNumber: '#CMD-OFF-1',
      destinationType: 'TAKEAWAY',
      action: 'PAY',
      paymentMethod: 'CARD',
      items: [
        { productId: 'p1', name: 'Bissap', quantity: 1, unitPriceFcfa: 1500, prepStation: 'BAR' },
      ],
    });
    expect(cardRejected).toBe(false);
    expect(service.errorMessage()).toContain('carte');

    const queued = await service.submitOrder({
      ticketNumber: '#CMD-OFF-2',
      destinationType: 'TAKEAWAY',
      action: 'SEND_TO_KITCHEN',
      items: [
        { productId: 'p1', name: 'Bissap', quantity: 2, unitPriceFcfa: 1500, prepStation: 'BAR' },
      ],
    });
    expect(queued).toBe(true);
    expect(enqueueMock).toHaveBeenCalledTimes(1);
  });

  it('enregistre activeCooksCount depuis /api/restaurant/catalog', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        categories: [],
        products: [],
        roomsInStay: [],
        activeCooksCount: 0,
      }),
    } as Response);

    await service.loadCatalog();
    expect(service.activeCooksCount()).toBe(0);
  });

  it('joue une cloche de notification cuisine plus claire et plus forte quand le son est actif', () => {
    const frequencies: number[] = [];
    const peakGains: number[] = [];
    const fakeCtx = {
      state: 'running',
      currentTime: 10,
      destination: {},
      createOscillator: jest.fn(() => ({
        type: 'sine',
        frequency: {
          setValueAtTime: jest.fn((f: number) => frequencies.push(f)),
        },
        connect: jest.fn(),
        start: jest.fn(),
        stop: jest.fn(),
      })),
      createGain: jest.fn(() => ({
        gain: {
          setValueAtTime: jest.fn((g: number) => peakGains.push(g)),
          exponentialRampToValueAtTime: jest.fn(),
        },
        connect: jest.fn(),
      })),
    };
    (globalThis as any).window = { AudioContext: jest.fn(() => fakeCtx) };

    (service as any).userInteracted = true;
    service.playNotificationTone('NEW_ORDER');

    expect(frequencies).toEqual([1318.5, 2637, 1568, 3136]);
    expect(Math.max(...peakGains)).toBeGreaterThanOrEqual(0.3);

    service.toggleSound();
    const callsBeforeMuted = fakeCtx.createOscillator.mock.calls.length;
    service.playNotificationTone('NEW_ORDER');
    expect(fakeCtx.createOscillator.mock.calls.length).toBe(callsBeforeMuted);
  });
});
