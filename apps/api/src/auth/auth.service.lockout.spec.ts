import { HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { hashPassword } from './password-hash.util';

interface MockBucketRow {
  key: string;
  scope: string;
  ipAddress: string;
  email: string | null;
  failures: number;
  windowStart: Date;
  lockedUntil: Date | null;
  updatedAt: Date;
}

describe('AuthService — limitation des tentatives de connexion par couple, compte et plafond IP', () => {
  const originalFlag = process.env.AUTH_DISABLE_LOGIN_LOCKOUT;

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    } else {
      process.env.AUTH_DISABLE_LOGIN_LOCKOUT = originalFlag;
    }
  });

  function createSharedMockInfra(initialUsers: any[]) {
    const usersMap = new Map<string, any>();
    for (const u of initialUsers) {
      usersMap.set(u.email, { failedLoginsWindowAt: null, ...u });
    }
    const bucketsMap = new Map<string, MockBucketRow>();
    const auditLogs: any[] = [];

    const buildPrisma = () => {
      const txClient: any = {
        user: {
          findUnique: async ({ where }: any) => {
            const u = where.email ? usersMap.get(where.email) : [...usersMap.values()].find((x) => x.id === where.id);
            return u ? { ...u } : null;
          },
          update: async ({ where, data }: any) => {
            const u = [...usersMap.values()].find((x) => x.id === where.id || x.email === where.email);
            if (!u) throw new Error('User not found in mock');
            Object.assign(u, data);
            return { ...u };
          },
        },
        refreshToken: {
          create: async ({ data }: any) => ({ id: 'rt-1', ...data }),
        },
        loginAttemptBucket: {
          findUnique: async ({ where }: any) => {
            const row = bucketsMap.get(where.key);
            return row ? { ...row } : null;
          },
          upsert: async ({ where, create, update }: any) => {
            const existing = bucketsMap.get(where.key);
            const next: MockBucketRow = existing
              ? { ...existing, ...update, updatedAt: new Date() }
              : { ...create, updatedAt: new Date() };
            bucketsMap.set(where.key, next);
            return { ...next };
          },
          deleteMany: async ({ where }: any) => {
            let count = 0;
            for (const [k, row] of bucketsMap.entries()) {
              let match = true;
              if (where?.key && row.key !== where.key) match = false;
              if (where?.scope && row.scope !== where.scope) match = false;
              if (where?.email && row.email !== where.email) match = false;
              if (where?.updatedAt?.lt && !(row.updatedAt < where.updatedAt.lt)) match = false;
              if (match) {
                bucketsMap.delete(k);
                count += 1;
              }
            }
            return { count };
          },
        },
        auditLog: {
          findFirst: async () => null,
          create: async ({ data }: any) => {
            auditLogs.push(data);
            return data;
          },
        },
      };

      const prismaMock: any = {
        ...txClient,
        $transaction: async (fn: (tx: any) => Promise<any>) => fn(txClient),
      };
      return prismaMock;
    };

    return {
      usersMap,
      bucketsMap,
      auditLogs,
      createService: () => new AuthService(buildPrisma(), {} as any),
    };
  }

  async function expectThrowsStatus(fn: () => Promise<any>, expectedStatus: number): Promise<string> {
    let caught: any = null;
    try {
      await fn();
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).getStatus()).toBe(expectedStatus);
    return String((caught as HttpException).message);
  }

  it('même IP Wi-Fi : 5 échecs d’Alice bloquent Alice (429 + HH:MM) sans bloquer Bob qui se connecte avec succès', async () => {
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    const pwdAlice = await hashPassword('AliceSecret2026!');
    const pwdBob = await hashPassword('BobSecret2026!');
    const infra = createSharedMockInfra([
      {
        id: 'usr-alice',
        email: 'alice@residenceblue.sn',
        role: 'RECEPTION',
        passwordHash: pwdAlice,
        isActive: true,
        deletedAt: null,
        failedLogins: 0,
        lockedUntil: null,
      },
      {
        id: 'usr-bob',
        email: 'bob@residenceblue.sn',
        role: 'SERVEUR',
        passwordHash: pwdBob,
        isActive: true,
        deletedAt: null,
        failedLogins: 0,
        lockedUntil: null,
      },
    ]);
    const service = infra.createService();
    const hotelWifiIp = '196.200.10.25';

    // Échecs 1 et 2 -> message simple sans alerte restante
    const msg1 = await expectThrowsStatus(
      () => service.login({ login: 'alice@residenceblue.sn', password: 'WrongPassword1!' }, { ip: hotelWifiIp }),
      HttpStatus.UNAUTHORIZED,
    );
    expect(msg1).toBe('Identifiants incorrects.');

    await expectThrowsStatus(
      () => service.login({ login: 'alice@residenceblue.sn', password: 'WrongPassword2!' }, { ip: hotelWifiIp }),
      HttpStatus.UNAUTHORIZED,
    );

    // Échec 3 -> avertissement "il vous reste 2 essais"
    const msg3 = await expectThrowsStatus(
      () => service.login({ login: '  ALICE@residenceblue.sn ', password: 'WrongPassword3!' }, { ip: hotelWifiIp }),
      HttpStatus.UNAUTHORIZED,
    );
    expect(msg3).toContain('Attention : il vous reste 2 essais.');

    // Échec 4 -> avertissement "il vous reste 1 essai"
    const msg4 = await expectThrowsStatus(
      () => service.login({ login: 'alice@residenceblue.sn', password: 'WrongPassword4!' }, { ip: hotelWifiIp }),
      HttpStatus.UNAUTHORIZED,
    );
    expect(msg4).toContain('Attention : il vous reste 1 essai.');

    // Échec 5 -> HTTP 429 "Trop d'essais. Réessayez à HH:MM." (couple bloqué, mais compte DB non verrouillé!)
    const msg5 = await expectThrowsStatus(
      () => service.login({ login: 'alice@residenceblue.sn', password: 'WrongPassword5!' }, { ip: hotelWifiIp }),
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(msg5).toMatch(/^Trop d'essais\. Réessayez à \d{2}:\d{2}\.$/);
    expect(infra.usersMap.get('alice@residenceblue.sn').lockedUntil).toBeNull();

    // Même depuis une AUTRE IP, Alice peut toujours se connecter (seul le couple (hotelWifiIp, alice) est verrouillé)
    const aliceOtherIpRes = await service.login(
      { login: 'alice@residenceblue.sn', password: 'AliceSecret2026!' },
      { ip: '41.82.55.10' },
    );
    expect(aliceOtherIpRes.status).toBe('AUTHENTICATED');

    // Sur le même Wi-Fi de l'hôtel, Bob se connecte immédiatement sans être bloqué
    const bobRes = await service.login(
      { login: 'bob@residenceblue.sn', password: 'BobSecret2026!' },
      { ip: hotelWifiIp },
    );
    expect(bobRes.status).toBe('AUTHENTICATED');
  }, 20000);

  it('une connexion réussie remet à zéro le compteur du couple (ip, email) uniquement, pas celui d’un autre utilisateur sur la même IP', async () => {
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    const pwdAlice = await hashPassword('AliceSecret2026!');
    const pwdBob = await hashPassword('BobSecret2026!');
    const infra = createSharedMockInfra([
      {
        id: 'usr-alice',
        email: 'alice@residenceblue.sn',
        role: 'RECEPTION',
        passwordHash: pwdAlice,
        isActive: true,
        deletedAt: null,
        failedLogins: 0,
        lockedUntil: null,
      },
      {
        id: 'usr-bob',
        email: 'bob@residenceblue.sn',
        role: 'RECEPTION',
        passwordHash: pwdBob,
        isActive: true,
        deletedAt: null,
        failedLogins: 0,
        lockedUntil: null,
      },
    ]);
    const service = infra.createService();
    const ip = '10.1.1.5';

    // Alice fait 4 échecs, puis réussit
    for (let i = 0; i < 4; i++) {
      await expectThrowsStatus(
        () => service.login({ login: 'alice@residenceblue.sn', password: 'Bad!' }, { ip }),
        HttpStatus.UNAUTHORIZED,
      );
    }
    // Bob fait 2 échecs en parallèle
    for (let i = 0; i < 2; i++) {
      await expectThrowsStatus(
        () => service.login({ login: 'bob@residenceblue.sn', password: 'Bad!' }, { ip }),
        HttpStatus.UNAUTHORIZED,
      );
    }

    await service.login({ login: 'alice@residenceblue.sn', password: 'AliceSecret2026!' }, { ip });
    expect(infra.bucketsMap.has(`pair:${ip}:alice@residenceblue.sn`)).toBe(false);
    // Le compteur de Bob reste intact à 2
    expect(infra.bucketsMap.get(`pair:${ip}:bob@residenceblue.sn`)?.failures).toBe(2);

    // Prochain échec de Bob = 3e -> il reste 2 essais
    const bob3 = await expectThrowsStatus(
      () => service.login({ login: 'bob@residenceblue.sn', password: 'Bad!' }, { ip }),
      HttpStatus.UNAUTHORIZED,
    );
    expect(bob3).toContain('il vous reste 2 essais.');
  }, 20000);

  it('persistance simulée au redémarrage de l’API et déblocage automatique après expiration', async () => {
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    const pwd = await hashPassword('ValidPass2026!');
    const infra = createSharedMockInfra([
      {
        id: 'usr-1',
        email: 'restart@residenceblue.sn',
        role: 'RECEPTION',
        passwordHash: pwd,
        isActive: true,
        deletedAt: null,
        failedLogins: 0,
        lockedUntil: null,
      },
    ]);
    const service1 = infra.createService();
    const ip = '10.2.2.2';

    for (let i = 0; i < 5; i++) {
      await service1.login({ login: 'restart@residenceblue.sn', password: 'Wrong!' }, { ip }).catch(() => undefined);
    }

    // Nouvelle instance (simule un redémarrage du serveur API) -> toujours bloqué (429)
    const service2 = infra.createService();
    await expectThrowsStatus(
      () => service2.login({ login: 'restart@residenceblue.sn', password: 'ValidPass2026!' }, { ip }),
      HttpStatus.TOO_MANY_REQUESTS,
    );

    // Simulation de l'expiration après 15 min
    const bucket = infra.bucketsMap.get(`pair:${ip}:restart@residenceblue.sn`)!;
    bucket.lockedUntil = new Date(Date.now() - 1000);
    const okRes = await service2.login({ login: 'restart@residenceblue.sn', password: 'ValidPass2026!' }, { ip });
    expect(okRes.status).toBe('AUTHENTICATED');
  }, 20000);

  it('verrou du compte en base après 10 échecs multi-IP en 30 min -> blocage court 5 min qui se lève automatiquement', async () => {
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    const pwd = await hashPassword('DirectorPass2026!');
    const infra = createSharedMockInfra([
      {
        id: 'usr-dir',
        email: 'dir@residenceblue.sn',
        role: 'DIRECTION',
        passwordHash: pwd,
        isActive: true,
        deletedAt: null,
        failedLogins: 0,
        lockedUntil: null,
      },
    ]);
    const service = infra.createService();

    // 9 échecs depuis 9 IP différentes : pas encore bloqué
    for (let i = 1; i <= 9; i++) {
      await expectThrowsStatus(
        () => service.login({ login: 'dir@residenceblue.sn', password: 'Wrong!' }, { ip: `203.0.113.${i}` }),
        HttpStatus.UNAUTHORIZED,
      );
      expect(infra.usersMap.get('dir@residenceblue.sn').lockedUntil).toBeNull();
    }

    // 10e échec depuis une 10e IP -> verrou court 5 min (~5 min) + HTTP 429
    const beforeMs = Date.now();
    await expectThrowsStatus(
      () => service.login({ login: 'dir@residenceblue.sn', password: 'Wrong!' }, { ip: '203.0.113.10' }),
      HttpStatus.TOO_MANY_REQUESTS,
    );
    const lockedUntil: Date = infra.usersMap.get('dir@residenceblue.sn').lockedUntil;
    expect(lockedUntil).toBeInstanceOf(Date);
    const deltaMs = lockedUntil.getTime() - beforeMs;
    expect(deltaMs).toBeGreaterThan(4 * 60 * 1000);
    expect(deltaMs).toBeLessThanOrEqual(5 * 60 * 1000 + 2000);

    // Une 11e IP est bloquée pendant les 5 min
    await expectThrowsStatus(
      () => service.login({ login: 'dir@residenceblue.sn', password: 'DirectorPass2026!' }, { ip: '203.0.113.99' }),
      HttpStatus.TOO_MANY_REQUESTS,
    );

    // Une fois les 5 min écoulées, la connexion réussit automatiquement
    infra.usersMap.get('dir@residenceblue.sn').lockedUntil = new Date(Date.now() - 1000);
    const okRes = await service.login(
      { login: 'dir@residenceblue.sn', password: 'DirectorPass2026!' },
      { ip: '203.0.113.99' },
    );
    expect(okRes.status).toBe('AUTHENTICATED');
  }, 25000);

  it('plafond global par IP seule : ne bloque pas avant 30 échecs multi-comptes et bloque au 30e', async () => {
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    const infra = createSharedMockInfra([]);
    const service = infra.createService();
    const attackerIp = '198.51.100.250';

    // 29 échecs sur 29 e-mails différents -> aucun 429
    for (let i = 1; i <= 29; i++) {
      await expectThrowsStatus(
        () => service.login({ login: `inconnu.${i}@residenceblue.sn`, password: 'SprayPassword!' }, { ip: attackerIp }),
        HttpStatus.UNAUTHORIZED,
      );
    }

    // 30e échec -> HTTP 429 au niveau IP
    const msg30 = await expectThrowsStatus(
      () => service.login({ login: 'inconnu.30@residenceblue.sn', password: 'SprayPassword!' }, { ip: attackerIp }),
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(msg30).toMatch(/^Trop d'essais\. Réessayez à \d{2}:\d{2}\.$/);

    // Un 31e e-mail tout neuf depuis cette même IP est également bloqué (429)
    await expectThrowsStatus(
      () => service.login({ login: 'inconnu.31@residenceblue.sn', password: 'SprayPassword!' }, { ip: attackerIp }),
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }, 20000);

  it('réponses strictement identiques entre compte inexistant et mauvais mot de passe, audit sans mot de passe et purge > 24h', async () => {
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    const pwd = await hashPassword('RealPass2026!');
    const infra = createSharedMockInfra([
      {
        id: 'usr-real',
        email: 'reel@residenceblue.sn',
        role: 'SERVEUR',
        passwordHash: pwd,
        isActive: true,
        deletedAt: null,
        failedLogins: 0,
        lockedUntil: null,
      },
    ]);
    // Ajouter une vieille ligne > 24h pour vérifier la purge automatique
    infra.bucketsMap.set('pair:1.1.1.1:stale@residenceblue.sn', {
      key: 'pair:1.1.1.1:stale@residenceblue.sn',
      scope: 'PAIR',
      ipAddress: '1.1.1.1',
      email: 'stale@residenceblue.sn',
      failures: 2,
      windowStart: new Date(Date.now() - 48 * 3600 * 1000),
      lockedUntil: null,
      updatedAt: new Date(Date.now() - 25 * 3600 * 1000),
    });

    const service = infra.createService();
    const secretTested = 'SecretMotDePasseTest999!';
    const realMsgs: string[] = [];
    const fakeMsgs: string[] = [];

    for (let i = 1; i <= 4; i++) {
      realMsgs.push(
        await expectThrowsStatus(
          () => service.login({ login: 'reel@residenceblue.sn', password: secretTested }, { ip: '10.9.9.1' }),
          HttpStatus.UNAUTHORIZED,
        ),
      );
      fakeMsgs.push(
        await expectThrowsStatus(
          () => service.login({ login: 'faux@residenceblue.sn', password: secretTested }, { ip: '10.9.9.2' }),
          HttpStatus.UNAUTHORIZED,
        ),
      );
    }
    expect(realMsgs).toEqual(fakeMsgs);
    expect(infra.bucketsMap.has('pair:1.1.1.1:stale@residenceblue.sn')).toBe(false);

    const lockReal = await expectThrowsStatus(
      () => service.login({ login: 'reel@residenceblue.sn', password: secretTested }, { ip: '10.9.9.1' }),
      HttpStatus.TOO_MANY_REQUESTS,
    );
    const lockFake = await expectThrowsStatus(
      () => service.login({ login: 'faux@residenceblue.sn', password: secretTested }, { ip: '10.9.9.2' }),
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(lockReal).toBe(lockFake);

    // Vérifier l'AuditLog : blocages journalisés, aucun mot de passe en clair
    const lockedEvents = infra.auditLogs.filter((l) => l.action === 'LOGIN_LOCKED');
    expect(lockedEvents.length).toBe(2);
    expect(JSON.stringify(infra.auditLogs)).not.toContain(secretTested);
    expect(JSON.stringify(infra.auditLogs)).not.toContain('RealPass2026!');
  }, 20000);

  it('ne bloque jamais (retourne 401) lorsque AUTH_DISABLE_LOGIN_LOCKOUT=true en mode test', async () => {
    process.env.AUTH_DISABLE_LOGIN_LOCKOUT = 'true';
    const passwordHash = await hashPassword('BonMotDePasse2026!');
    const infra = createSharedMockInfra([
      {
        id: 'usr-2',
        email: 'mode.test@residenceblue.sn',
        role: 'RECEPTION',
        passwordHash,
        isActive: true,
        deletedAt: null,
        failedLogins: 5,
        lockedUntil: new Date(Date.now() + 10 * 60 * 1000),
      },
    ]);
    const service = infra.createService();

    for (let i = 1; i <= 7; i++) {
      await expect(
        service.login({ login: 'mode.test@residenceblue.sn', password: 'MauvaisPassword!' }, { ip: '10.0.0.2' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }

    expect(infra.auditLogs.length).toBe(7);
    expect(infra.usersMap.get('mode.test@residenceblue.sn').failedLogins).toBe(5);
  }, 20000);
});
