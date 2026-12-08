import { ConnexionPageComponent } from './connexion-page.component';
import { fetchPublicWeather } from './auth-backdrop.component';
import { formatDakarDateTime, msUntilNextMinute } from './dakar-clock.util';
import { Role } from '@residence-blue/shared';

describe('ConnexionPageComponent', () => {
  let component: ConnexionPageComponent;

  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        hotelName: 'Résidence Blue',
        tagline: 'Hôtel Boutique • Grand Standing, Thiès',
        fullAddress: 'Rue 47 Grand Standing, Thiès',
        supportPhone: '+221 33 954 18 68',
        secondaryPhones: '+221 78 426 64 56',
      }),
    }) as any;
    component = new ConnexionPageComponent();
  });

  afterEach(() => {
    component.ngOnDestroy();
    component.authService.clearTimersForTest();
    jest.restoreAllMocks();
  });

  it('devrait être initialisé avec les champs vides et « Rester connecté » décoché par défaut', () => {
    expect(component).toBeTruthy();
    expect(component.login()).toBe('');
    expect(component.password()).toBe('');
    expect(component.stayConnected8h()).toBe(false);
    expect(component.loginInvalid()).toBe(false);
    expect(component.passwordInvalid()).toBe(false);
    expect(component.errorMessage()).toBeNull();
  });

  it('devrait basculer la visibilité du mot de passe', () => {
    expect(component.showPassword()).toBe(false);
    component.togglePasswordVisibility();
    expect(component.showPassword()).toBe(true);
    component.togglePasswordVisibility();
    expect(component.showPassword()).toBe(false);
  });

  it('devrait marquer les champs invalides si la soumission est vide', async () => {
    await component.handleLogin();
    expect(component.loginInvalid()).toBe(true);
    expect(component.passwordInvalid()).toBe(true);
  });

  it('devrait afficher une erreur générique si les identifiants sont erronés', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Identifiants incorrects.' }),
    }) as any;

    component.login.set('inconnu@residenceblue.sn');
    component.password.set('FauxMotDePasse!');

    await component.handleLogin();

    expect(component.errorMessage()).toContain('Identifiants incorrects');
  });

  it('devrait réussir la connexion directe pour DIRECTION sans 2FA', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: 'AUTHENTICATED',
        accessToken: 'access-jwt-token',
        expiresInSeconds: 900,
        user: {
          id: 'dir-1',
          email: 'aissatou.ba@residenceblue.sn',
          fullName: 'Aïssatou Ba',
          role: Role.DIRECTION,
          jobTitle: 'Directrice',
          totpEnabled: false,
          totpRequired: false,
        },
      }),
    }) as any;

    component.login.set('aissatou.ba@residenceblue.sn');
    component.password.set('MotDePasseRobuste2026!');

    await component.handleLogin();
    expect(component.errorMessage()).toBeNull();
    expect(component.authService.isAuthenticated()).toBe(true);
  });

  it('devrait charger l’identité et les téléphones depuis la route publique sans rien inventer si vides', async () => {
    component.ngOnInit();
    await new Promise((r) => setTimeout(r, 10));

    expect(component.hotelName()).toBe('Résidence Blue');
    expect(component.hotelPhones()).toEqual(['+221 33 954 18 68', '+221 78 426 64 56']);

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ hotelName: 'Hôtel Test', tagline: '', fullAddress: '', supportPhone: '', secondaryPhones: '' }),
    }) as any;
    component.ngOnInit();
    await new Promise((r) => setTimeout(r, 10));
    expect(component.hotelName()).toBe('Hôtel Test');
    expect(component.hotelPhones()).toEqual([]);
  });

  it('devrait ignorer un double envoi pendant le chargement', async () => {
    let resolveFetch!: (val: any) => void;
    const fetchSpy = jest.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    global.fetch = fetchSpy as any;

    component.login.set('fatou.ndiaye@residenceblue.sn');
    component.password.set('MotDePasseRobuste2026!');

    const first = component.handleLogin();
    const second = component.handleLogin();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveFetch({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Identifiants incorrects.' }),
    });
    await Promise.all([first, second]);
  });

  it('devrait formater la date et l’heure en fuseau Africa/Dakar même autour de minuit', () => {
    // 23:59 UTC = 23:59 Dakar (Mardi 8 décembre 2026)
    const beforeMidnight = formatDakarDateTime(new Date(Date.UTC(2026, 11, 8, 23, 59, 30)));
    expect(beforeMidnight.weekday).toBe('Mardi');
    expect(beforeMidnight.dateLabel).toBe('8 décembre 2026');
    expect(beforeMidnight.timeLabel).toBe('23:59');

    // 00:00 UTC = 00:00 Dakar (Mercredi 9 décembre 2026)
    const afterMidnight = formatDakarDateTime(new Date(Date.UTC(2026, 11, 9, 0, 0, 5)));
    expect(afterMidnight.weekday).toBe('Mercredi');
    expect(afterMidnight.dateLabel).toBe('9 décembre 2026');
    expect(afterMidnight.timeLabel).toBe('00:00');

    expect(msUntilNextMinute(Date.UTC(2026, 11, 8, 23, 59, 45))).toBe(15_000);
  });

  it('devrait charger la météo uniquement depuis /api/meteo/publique et rester silencieux sur 204 ou erreur', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce({
      status: 200,
      json: async () => ({
        temperatureC: 31,
        weatherCode: 0,
        isDay: true,
        minTempC: 24,
        maxTempC: 33,
        label: 'Ciel dégagé',
        updatedAt: '2026-12-08T12:00:00.000Z',
      }),
    });
    global.fetch = fetchMock as any;

    const ok = await fetchPublicWeather();
    expect(fetchMock).toHaveBeenCalledWith('/api/meteo/publique', { credentials: 'same-origin' });
    expect(ok?.temperatureC).toBe(31);

    global.fetch = jest.fn().mockResolvedValueOnce({ status: 204 }) as any;
    expect(await fetchPublicWeather()).toBeNull();

    global.fetch = jest.fn().mockRejectedValueOnce(new Error('Network down')) as any;
    expect(await fetchPublicWeather()).toBeNull();
  });
});
