import { HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { hashPassword } from './password-hash.util';

describe('AuthService — blocage anti-tentatives (sécurité & mode test)', () => {
  const originalFlag = process.env.AUTH_DISABLE_LOGIN_LOCKOUT;

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    } else {
      process.env.AUTH_DISABLE_LOGIN_LOCKOUT = originalFlag;
    }
  });

  function createServiceWithMockUser(initialUser: any) {
    const userState = { ...initialUser };
    const auditLogs: any[] = [];
    const mockPrisma: any = {
      user: {
        findUnique: async ({ where }: any) =>
          where.email === userState.email ? { ...userState } : null,
        update: async ({ data }: any) => {
          Object.assign(userState, data);
          return { ...userState };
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
    const service = new AuthService(mockPrisma, {} as any);
    return { service, userState, auditLogs };
  }

  it('bloque par défaut (HTTP 429) après 5 tentatives échouées lorsque AUTH_DISABLE_LOGIN_LOCKOUT est absent', async () => {
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    const passwordHash = await hashPassword('BonMotDePasse2026!');
    const { service, userState } = createServiceWithMockUser({
      id: 'usr-1',
      email: 'test@residenceblue.sn',
      passwordHash,
      isActive: true,
      deletedAt: null,
      failedLogins: 0,
      lockedUntil: null,
    });

    for (let i = 1; i <= 4; i++) {
      await expect(
        service.login({ login: 'test@residenceblue.sn', password: 'MauvaisPassword!' }, { ip: '10.0.0.1' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }

    let caught: unknown = null;
    try {
      await service.login(
        { login: 'test@residenceblue.sn', password: 'MauvaisPassword!' },
        { ip: '10.0.0.1' },
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(userState.lockedUntil).toBeInstanceOf(Date);
  }, 20000);

  it('ne bloque jamais (retourne 401) lorsque AUTH_DISABLE_LOGIN_LOCKOUT=true en mode test', async () => {
    process.env.AUTH_DISABLE_LOGIN_LOCKOUT = 'true';
    const passwordHash = await hashPassword('BonMotDePasse2026!');
    const { service, userState, auditLogs } = createServiceWithMockUser({
      id: 'usr-2',
      email: 'mode.test@residenceblue.sn',
      passwordHash,
      isActive: true,
      deletedAt: null,
      failedLogins: 5,
      lockedUntil: new Date(Date.now() + 10 * 60 * 1000),
    });

    for (let i = 1; i <= 7; i++) {
      await expect(
        service.login({ login: 'mode.test@residenceblue.sn', password: 'MauvaisPassword!' }, { ip: '10.0.0.2' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    }

    // L'audit enregistre toujours les tentatives échouées, mais aucune erreur 429 n'est levée
    expect(auditLogs.length).toBe(7);
    expect(userState.failedLogins).toBe(5);
  }, 20000);
});
