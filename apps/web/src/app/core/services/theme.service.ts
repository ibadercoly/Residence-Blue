import { Injectable, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

export type ThemeMode = 'light' | 'dark';

export const THEME_PREFERENCE_PREFIX = 'theme_preference_';
export const LEGACY_THEME_STORAGE_KEY = 'rb_theme';

export function buildUserThemeStorageKey(userId: string): string {
  return `${THEME_PREFERENCE_PREFIX}${userId.trim()}`;
}

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly doc: Document | null;
  private activeUserId: string | null = null;

  readonly theme = signal<ThemeMode>('light');
  readonly isDark = computed(() => this.theme() === 'dark');

  constructor() {
    let injectedDoc: Document | null = null;
    try {
      const candidate = inject(DOCUMENT, { optional: true }) as Document | null;
      injectedDoc = candidate && typeof candidate.querySelector === 'function' ? candidate : null;
    } catch {
      injectedDoc = null;
    }
    this.doc = injectedDoc ?? (typeof document !== 'undefined' ? document : null);
    this.removeLegacyGlobalPreference();
    this.applyTheme('light');
  }

  getActiveUserId(): string | null {
    return this.activeUserId;
  }

  loadThemeForUser(userId: string | null | undefined): ThemeMode {
    const normalizedId = typeof userId === 'string' ? userId.trim() : '';
    if (!normalizedId) {
      this.resetToLight();
      return 'light';
    }
    this.activeUserId = normalizedId;
    const mode = this.readUserStoredTheme(normalizedId);
    this.theme.set(mode);
    this.applyTheme(mode);
    return mode;
  }

  resetToLight(): void {
    this.activeUserId = null;
    this.theme.set('light');
    this.applyTheme('light');
  }

  toggleTheme(userIdOverride?: string | null): ThemeMode {
    const next: ThemeMode = this.theme() === 'dark' ? 'light' : 'dark';
    this.setTheme(next, userIdOverride);
    return next;
  }

  setTheme(mode: ThemeMode, userIdOverride?: string | null): void {
    const overrideId = typeof userIdOverride === 'string' ? userIdOverride.trim() : '';
    const effectiveUserId = overrideId || this.activeUserId;
    if (effectiveUserId) {
      this.activeUserId = effectiveUserId;
      this.persistUserTheme(effectiveUserId, mode);
    }
    this.theme.set(mode);
    this.applyTheme(mode);
  }

  private removeLegacyGlobalPreference(): void {
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
        localStorage.removeItem(LEGACY_THEME_STORAGE_KEY);
      }
    } catch {
      // Stockage local indisponible
    }
  }

  private readUserStoredTheme(userId: string): ThemeMode {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(buildUserThemeStorageKey(userId));
        if (saved === 'dark' || saved === 'light') {
          return saved;
        }
      }
    } catch {
      // Stockage local indisponible (navigation privée / contexte restreint)
    }
    return 'light';
  }

  private persistUserTheme(userId: string, mode: ThemeMode): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(buildUserThemeStorageKey(userId), mode);
      }
    } catch {
      // Ignorer si le stockage local est bloqué
    }
  }

  private applyTheme(mode: ThemeMode): void {
    const targetDoc = this.doc ?? (typeof document !== 'undefined' ? document : null);
    if (!targetDoc) return;

    const root = targetDoc.documentElement;
    if (root?.classList) {
      root.classList.toggle('dark', mode === 'dark');
    }
    if (typeof root?.setAttribute === 'function') {
      root.setAttribute('data-theme', mode);
    }

    const themeMeta = targetDoc.querySelector?.('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', mode === 'dark' ? '#12181A' : '#00666f');
    }
  }
}
