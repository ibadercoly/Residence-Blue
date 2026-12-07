import {
  LEGACY_THEME_STORAGE_KEY,
  THEME_PREFERENCE_PREFIX,
  ThemeService,
  buildUserThemeStorageKey,
} from './theme.service';

describe('ThemeService', () => {
  let storageMap: Map<string, string>;
  let classSet: Set<string>;
  let attributesMap: Map<string, string>;
  let themeMetaContent: string;
  let originalDocument: Document | undefined;

  beforeEach(() => {
    storageMap = new Map<string, string>();
    classSet = new Set<string>();
    attributesMap = new Map<string, string>();
    themeMetaContent = '#00666f';
    originalDocument = (global as any).document;

    (global as any).localStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => storageMap.set(k, v),
      removeItem: (k: string) => storageMap.delete(k),
      clear: () => storageMap.clear(),
    };

    (global as any).document = {
      documentElement: {
        setAttribute: (name: string, val: string) => {
          attributesMap.set(name, val);
        },
        classList: {
          toggle: (cls: string, force?: boolean) => {
            if (force === undefined) {
              if (classSet.has(cls)) {
                classSet.delete(cls);
                return false;
              }
              classSet.add(cls);
              return true;
            }
            if (force) classSet.add(cls);
            else classSet.delete(cls);
            return force;
          },
          contains: (cls: string) => classSet.has(cls),
        },
      },
      querySelector: (selector: string) =>
        selector === 'meta[name="theme-color"]'
          ? {
              setAttribute: (_attr: string, val: string) => {
                themeMetaContent = val;
              },
            }
          : null,
    } as unknown as Document;
  });

  afterEach(() => {
    (global as any).document = originalDocument;
  });

  it('devrait démarrer en thème clair par défaut et supprimer une éventuelle clé globale obsolète', () => {
    storageMap.set(LEGACY_THEME_STORAGE_KEY, 'dark');
    const service = new ThemeService();

    expect(service.theme()).toBe('light');
    expect(service.isDark()).toBe(false);
    expect(classSet.has('dark')).toBe(false);
    expect(attributesMap.get('data-theme')).toBe('light');
    expect(themeMetaContent).toBe('#00666f');
    expect(storageMap.has(LEGACY_THEME_STORAGE_KEY)).toBe(false);
  });

  it('devrait sauvegarder et isoler la préférence par identifiant utilisateur', () => {
    const service = new ThemeService();

    // Utilisateur A : clair par défaut, puis bascule en nuit
    expect(service.loadThemeForUser('user-a')).toBe('light');
    expect(storageMap.size).toBe(0);

    service.toggleTheme();
    expect(service.theme()).toBe('dark');
    expect(classSet.has('dark')).toBe(true);
    expect(attributesMap.get('data-theme')).toBe('dark');
    expect(storageMap.get(`${THEME_PREFERENCE_PREFIX}user-a`)).toBe('dark');
    expect(themeMetaContent).toBe('#12181A');

    // Déconnexion : retour immédiat au thème clair sans effacer la préférence de A
    service.resetToLight();
    expect(service.theme()).toBe('light');
    expect(classSet.has('dark')).toBe(false);
    expect(attributesMap.get('data-theme')).toBe('light');
    expect(storageMap.get(buildUserThemeStorageKey('user-a'))).toBe('dark');

    // Utilisateur B sur le même appareil : voit le mode clair
    expect(service.loadThemeForUser('user-b')).toBe('light');
    expect(service.isDark()).toBe(false);
    expect(classSet.has('dark')).toBe(false);

    // Reconnexion de l'utilisateur A : retrouve son mode nuit
    expect(service.loadThemeForUser('user-a')).toBe('dark');
    expect(service.isDark()).toBe(true);
    expect(classSet.has('dark')).toBe(true);
  });

  it('devrait permettre de forcer un identifiant lors de la bascule et ne pas écrire de clé globale sans utilisateur', () => {
    const service = new ThemeService();
    service.toggleTheme();
    expect(storageMap.size).toBe(0);

    service.resetToLight();
    service.toggleTheme('user-c');
    expect(service.isDark()).toBe(true);
    expect(storageMap.get('theme_preference_user-c')).toBe('dark');
  });
});
