import { THEME_STORAGE_KEY, ThemeService } from './theme.service';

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

  it('devrait démarrer en thème clair par défaut sans classe dark', () => {
    const service = new ThemeService();
    expect(service.theme()).toBe('light');
    expect(service.isDark()).toBe(false);
    expect(classSet.has('dark')).toBe(false);
    expect(attributesMap.get('data-theme')).toBe('light');
    expect(themeMetaContent).toBe('#00666f');
  });

  it('devrait basculer entre mode clair et mode nuit avec persistance localStorage', () => {
    const service = new ThemeService();

    service.toggleTheme();
    expect(service.theme()).toBe('dark');
    expect(service.isDark()).toBe(true);
    expect(classSet.has('dark')).toBe(true);
    expect(attributesMap.get('data-theme')).toBe('dark');
    expect(storageMap.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(themeMetaContent).toBe('#12181A');

    service.toggleTheme();
    expect(service.theme()).toBe('light');
    expect(service.isDark()).toBe(false);
    expect(classSet.has('dark')).toBe(false);
    expect(attributesMap.get('data-theme')).toBe('light');
    expect(storageMap.get(THEME_STORAGE_KEY)).toBe('light');
    expect(themeMetaContent).toBe('#00666f');
  });

  it('devrait restaurer le mode nuit sauvegardé au démarrage', () => {
    storageMap.set(THEME_STORAGE_KEY, 'dark');
    const service = new ThemeService();

    expect(service.theme()).toBe('dark');
    expect(service.isDark()).toBe(true);
    expect(classSet.has('dark')).toBe(true);
    expect(attributesMap.get('data-theme')).toBe('dark');
    expect(themeMetaContent).toBe('#12181A');
  });
});
