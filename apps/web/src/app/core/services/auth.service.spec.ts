import { Router } from '@angular/router';
import { AuthService, INACTIVITY_TIMEOUT_MS } from './auth.service';
import { ThemeService } from './theme.service';
import { Role } from '@residence-blue/shared';

describe('AuthService (Sécurité En Ligne)', () => {
  let service: AuthService;
  let mockRouter: { navigate: jest.Mock };
  let storageSpy: Map<string, string>;

  beforeEach(() => {
    storageSpy = new Map<string, string>();
    (global as any).localStorage = {
      getItem: (k: string) => storageSpy.get(k) ?? null,
      setItem: (k: string, v: string) => storageSpy.set(k, v),
      removeItem: (k: string) => storageSpy.delete(k),
      clear: () => storageSpy.clear(),
      get length() {
        return storageSpy.size;
      },
    };
    (global as any).sessionStorage = {
      getItem: () => null,
      setItem: jest.fn(),
      removeItem: jest.fn(),
      clear: jest.fn(),
      length: 0,
    };
    mockRouter = { navigate: jest.fn().mockResolvedValue(true) };
    service = new AuthService(mockRouter as unknown as Router);
  });

  afterEach(() => {
    service?.clearTimersForTest();
    jest.restoreAllMocks();
  });

  it('conserve le jeton d’accès uniquement en mémoire (jamais dans localStorage ni sessionStorage)', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: 'AUTHENTICATED',
        accessToken: 'jwt.header.sig',
        expiresInSeconds: 900,
        user: {
          id: 'u-1',
          email: 'fatou.ndiaye@residenceblue.sn',
          fullName: 'Fatou Ndiaye',
          role: Role.RECEPTION,
          jobTitle: 'Chef de Réception',
          totpEnabled: false,
          totpRequired: false,
        },
      }),
    }) as any;

    const result = await service.login({
      login: 'fatou.ndiaye@residenceblue.sn',
      password: 'PasswordSecurise2026!',
    });

    expect(result.status).toBe('AUTHENTICATED');
    expect(service.isAuthenticated()).toBe(true);
    expect(service.getAccessToken()).toBe('jwt.header.sig');
    expect(localStorage.getItem('residence_blue_auth_session')).toBeNull();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('authentifie directement un compte DIRECTION par mot de passe sans étape 2FA', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: 'AUTHENTICATED',
        accessToken: 'jwt.direction.verified',
        expiresInSeconds: 900,
        user: {
          id: 'u-dir',
          email: 'aissatou.ba@residenceblue.sn',
          fullName: 'Aïssatou Ba',
          role: Role.DIRECTION,
          jobTitle: 'Directrice',
          totpEnabled: false,
          totpRequired: false,
        },
      }),
    }) as any;

    const step1 = await service.login({
      login: 'aissatou.ba@residenceblue.sn',
      password: 'PasswordSecurise2026!',
    });

    expect(step1.status).toBe('AUTHENTICATED');
    expect(step1.user.role).toBe(Role.DIRECTION);
    expect(service.isAuthenticated()).toBe(true);
    expect(service.getAccessToken()).toBe('jwt.direction.verified');
  });

  it('déconnecte automatiquement après 30 minutes d’inactivité', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 'AUTHENTICATED',
          accessToken: 'jwt.short.lived',
          expiresInSeconds: 900,
          user: {
            id: 'u-1',
            email: 'fatou.ndiaye@residenceblue.sn',
            fullName: 'Fatou Ndiaye',
            role: Role.RECEPTION,
            jobTitle: 'Réception',
            totpEnabled: false,
            totpRequired: false,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ loggedOut: true }),
      }) as any;

    await service.login({
      login: 'fatou.ndiaye@residenceblue.sn',
      password: 'PasswordSecurise2026!',
    });
    expect(service.isAuthenticated()).toBe(true);

    service.simulateInactivityForTest(INACTIVITY_TIMEOUT_MS + 1000);
    const expired = await service.checkInactivityAndLogoutIfExpired();

    expect(expired).toBe(true);
    expect(service.isAuthenticated()).toBe(false);
    expect(service.getAccessToken()).toBeNull();
    expect(mockRouter.navigate).toHaveBeenCalledWith(['/connexion'], {
      queryParams: { reason: 'inactivity' },
    });
  });

  it('tente un rafraîchissement par cookie httpOnly sur erreur 401 et réessaye la requête', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 'AUTHENTICATED',
          accessToken: 'old-access-jwt',
          expiresInSeconds: 900,
          user: {
            id: 'u-1',
            email: 'fatou.ndiaye@residenceblue.sn',
            fullName: 'Fatou Ndiaye',
            role: Role.RECEPTION,
            jobTitle: 'Réception',
            totpEnabled: false,
            totpRequired: false,
          },
        }),
      })
      .mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          accessToken: 'rotated-access-jwt',
          expiresInSeconds: 900,
          user: {
            id: 'u-1',
            email: 'fatou.ndiaye@residenceblue.sn',
            fullName: 'Fatou Ndiaye',
            role: Role.RECEPTION,
            jobTitle: 'Réception',
            totpEnabled: false,
            totpRequired: false,
          },
        }),
      })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ items: [] }) }) as any;

    await service.login({
      login: 'fatou.ndiaye@residenceblue.sn',
      password: 'PasswordSecurise2026!',
    });

    const res = await service.authenticatedFetch('/api/guests');
    expect(res.ok).toBe(true);
    expect(service.getAccessToken()).toBe('rotated-access-jwt');
  });

  it('isole la préférence de mode nuit par utilisateur et réinitialise au mode clair à la déconnexion', async () => {
    const classSet = new Set<string>();
    const attributesMap = new Map<string, string>();
    const originalDoc = (global as any).document;
    (global as any).document = {
      documentElement: {
        setAttribute: (k: string, v: string) => attributesMap.set(k, v),
        classList: {
          toggle: (c: string, force?: boolean) => {
            if (force) classSet.add(c);
            else classSet.delete(c);
            return Boolean(force);
          },
          contains: (c: string) => classSet.has(c),
        },
      },
      querySelector: () => null,
    };

    try {
      const themeService = new ThemeService();
      const authWithTheme = new AuthService(
        mockRouter as unknown as Router,
        undefined,
        themeService,
      );

      global.fetch = jest
        .fn()
        // 1. Login Utilisateur A
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 'AUTHENTICATED',
            accessToken: 'jwt-a',
            expiresInSeconds: 900,
            user: {
              id: 'user-alpha',
              email: 'alpha@residenceblue.sn',
              fullName: 'Alpha Diop',
              role: Role.DIRECTION,
              jobTitle: 'Directeur',
              totpEnabled: false,
              totpRequired: false,
            },
          }),
        })
        // 2. Logout Utilisateur A
        .mockResolvedValueOnce({ ok: true, json: async () => ({ loggedOut: true }) })
        // 3. Login Utilisateur B
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 'AUTHENTICATED',
            accessToken: 'jwt-b',
            expiresInSeconds: 900,
            user: {
              id: 'user-beta',
              email: 'beta@residenceblue.sn',
              fullName: 'Beta Ndiaye',
              role: Role.RECEPTION,
              jobTitle: 'Réceptionniste',
              totpEnabled: false,
              totpRequired: false,
            },
          }),
        })
        // 4. Logout Utilisateur B
        .mockResolvedValueOnce({ ok: true, json: async () => ({ loggedOut: true }) })
        // 5. Reconnexion Utilisateur A
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            status: 'AUTHENTICATED',
            accessToken: 'jwt-a-2',
            expiresInSeconds: 900,
            user: {
              id: 'user-alpha',
              email: 'alpha@residenceblue.sn',
              fullName: 'Alpha Diop',
              role: Role.DIRECTION,
              jobTitle: 'Directeur',
              totpEnabled: false,
              totpRequired: false,
            },
          }),
        }) as any;

      await authWithTheme.login({ login: 'alpha@residenceblue.sn', password: 'PasswordSecurise2026!' });
      expect(themeService.theme()).toBe('light');

      themeService.toggleTheme();
      expect(themeService.theme()).toBe('dark');
      expect(localStorage.getItem('theme_preference_user-alpha')).toBe('dark');

      await authWithTheme.logout('manual');
      expect(themeService.theme()).toBe('light');
      expect(attributesMap.get('data-theme')).toBe('light');
      expect(classSet.has('dark')).toBe(false);

      await authWithTheme.login({ login: 'beta@residenceblue.sn', password: 'PasswordSecurise2026!' });
      expect(themeService.theme()).toBe('light');
      expect(attributesMap.get('data-theme')).toBe('light');

      await authWithTheme.logout('manual');
      await authWithTheme.login({ login: 'alpha@residenceblue.sn', password: 'PasswordSecurise2026!' });
      expect(themeService.theme()).toBe('dark');
      expect(attributesMap.get('data-theme')).toBe('dark');
      expect(classSet.has('dark')).toBe(true);

      authWithTheme.clearTimersForTest();
    } finally {
      (global as any).document = originalDoc;
    }
  });
});
