import { ConnexionPageComponent } from './connexion-page.component';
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
});
