import { Injectable, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'rb_theme';

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly doc: Document | null;

  readonly theme = signal<ThemeMode>(this.readStoredTheme());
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
    this.applyTheme(this.theme());
  }

  toggleTheme(): ThemeMode {
    const next: ThemeMode = this.theme() === 'dark' ? 'light' : 'dark';
    this.setTheme(next);
    return next;
  }

  setTheme(mode: ThemeMode): void {
    this.theme.set(mode);
    this.persistTheme(mode);
    this.applyTheme(mode);
  }

  private readStoredTheme(): ThemeMode {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(THEME_STORAGE_KEY);
        if (saved === 'dark' || saved === 'light') {
          return saved;
        }
      }
    } catch {
      // Stockage local indisponible (navigation privée / contexte restreint)
    }
    return 'light';
  }

  private persistTheme(mode: ThemeMode): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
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
