import { OutboxService } from './outbox.service';
import { IdbService } from './idb.service';
import { NetworkService } from './network.service';
import { OutboxItem, SyncStatus } from '@residence-blue/shared';

describe('OutboxService — BUG-018 (FIFO createdAt, clé idempotence conservée, sans idempotencyKey dans le body)', () => {
  let store: Map<string, OutboxItem>;
  let mockIdb: Partial<IdbService>;
  let mockNetwork: { isOnline: jest.Mock };
  let service: OutboxService;

  beforeEach(() => {
    store = new Map<string, OutboxItem>();
    mockIdb = {
      getAll: jest.fn(async () => Array.from(store.values()).map((v) => ({ ...v }))),
      put: jest.fn(async (_name: string, item: any) => {
        store.set(item.id, { ...item });
      }),
      delete: jest.fn(async (_name: string, key: IDBValidKey) => {
        store.delete(String(key));
      }),
    };
    mockNetwork = {
      isOnline: jest.fn().mockReturnValue(false),
    };
    service = new OutboxService(
      mockIdb as IdbService,
      mockNetwork as unknown as NetworkService,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('conserve la même clé d’idempotence en cas d’échec puis de réessai (pas de doublon)', async () => {
    const initialKey = '11111111-1111-4111-8111-111111111111';
    const queued = await service.enqueue(
      'RESERVATION_CREATE',
      '/api/reservations',
      {
        roomId: 'room-1',
        checkInDate: '2026-12-10',
        checkOutDate: '2026-12-12',
        idempotencyKey: 'should-be-stripped-from-body',
      },
      initialKey,
    );

    expect(queued.idempotencyKey).toBe(initialKey);
    expect((queued.payload as Record<string, unknown>)['idempotencyKey']).toBeUndefined();

    // Passage en ligne : 1re tentative -> 503 (échec serveur), 2e tentative -> 201 (succès)
    mockNetwork.isOnline.mockReturnValue(true);
    const seenHeaders: string[] = [];
    const seenBodies: Array<Record<string, unknown>> = [];

    global.fetch = jest
      .fn()
      .mockImplementationOnce(async (_url: string, init: RequestInit) => {
        const hdrs = init.headers as Record<string, string>;
        seenHeaders.push(hdrs['Idempotency-Key']);
        seenBodies.push(JSON.parse(String(init.body)));
        return { ok: false, status: 503, json: async () => ({ message: 'Temporairement indisponible' }) };
      })
      .mockImplementationOnce(async (_url: string, init: RequestInit) => {
        const hdrs = init.headers as Record<string, string>;
        seenHeaders.push(hdrs['Idempotency-Key']);
        seenBodies.push(JSON.parse(String(init.body)));
        return { ok: true, status: 201, json: async () => ({ id: 'res-created' }) };
      }) as any;

    await service.syncOutbox();
    // Toujours présent en outbox en état FAILED après la 1re tentative
    expect(store.size).toBe(1);
    const failedItem = Array.from(store.values())[0];
    expect(failedItem.status).toBe(SyncStatus.FAILED);
    expect(failedItem.retryCount).toBe(1);
    expect(failedItem.idempotencyKey).toBe(initialKey);

    // 2e tentative : exactement la même clé d'idempotence dans le header HTTP, jamais dans le body
    await service.syncOutbox();
    expect(store.size).toBe(0);
    expect(seenHeaders).toEqual([initialKey, initialKey]);
    expect(seenBodies[0]['idempotencyKey']).toBeUndefined();
    expect(seenBodies[1]['idempotencyKey']).toBeUndefined();
  });

  it('rejoue la file d’attente par ordre chronologique createdAt (FIFO), indépendamment de l’UUID', async () => {
    // Insérer volontairement un UUID lexicographiquement plus grand mais plus ancien
    store.set('zzzz-first', {
      id: 'zzzz-first',
      idempotencyKey: 'key-1',
      type: 'RESERVATION_CREATE',
      endpoint: '/api/reservations',
      payload: { step: 1 },
      createdAt: 1000,
      status: SyncStatus.PENDING,
      retryCount: 0,
    });
    store.set('aaaa-second', {
      id: 'aaaa-second',
      idempotencyKey: 'key-2',
      type: 'RESERVATION_UPDATE',
      endpoint: '/api/reservations/1',
      payload: { step: 2 },
      createdAt: 2000,
      status: SyncStatus.PENDING,
      retryCount: 0,
    });

    mockNetwork.isOnline.mockReturnValue(true);
    const executedOrder: Array<{ step: number; method: string }> = [];
    global.fetch = jest.fn(async (_url: string, init: RequestInit) => {
      const parsed = JSON.parse(String(init.body));
      executedOrder.push({ step: parsed.step, method: String(init.method) });
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }) as any;

    await service.syncOutbox();

    expect(executedOrder).toEqual([
      { step: 1, method: 'POST' },
      { step: 2, method: 'PATCH' },
    ]);
  });
});
