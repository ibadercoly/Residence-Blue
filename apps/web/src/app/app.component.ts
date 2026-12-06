import { Component, inject, signal } from '@angular/core';
import { Router, NavigationEnd, RouterOutlet } from '@angular/router';
import { LayoutComponent } from './shared/components/layout/layout.component';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, LayoutComponent],
  template: `
    @if (isConnexion()) {
      <router-outlet />
    } @else {
      <app-layout>
        <router-outlet />
      </app-layout>
    }
  `
})
export class AppComponent {
  private readonly router = inject(Router);
  private readonly themeService = inject(ThemeService);

  readonly isConnexion = signal<boolean>(
    typeof window !== 'undefined'
      ? window.location.pathname.startsWith('/connexion') ||
          window.location.pathname.startsWith('/changer-mot-de-passe')
      : false
  );

  constructor() {
    if (this.router?.events?.subscribe) {
      this.router.events.subscribe((event: unknown) => {
        if (event instanceof NavigationEnd) {
          const url = event.urlAfterRedirects || event.url || '';
          this.isConnexion.set(url.startsWith('/connexion') || url.startsWith('/changer-mot-de-passe'));
        }
      });
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => regs.forEach((reg) => void reg.update().catch(() => {})))
        .catch(() => {});
    }
  }
}
