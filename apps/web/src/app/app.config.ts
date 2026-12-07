import { ApplicationConfig, Injectable, inject, isDevMode, provideZoneChangeDetection } from '@angular/core';
import { PreloadingStrategy, Route, provideRouter, withPreloading } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { Observable, of } from 'rxjs';
import { AuthService } from './core/services/auth.service';
import { routes } from './app.routes';

/**
 * Évite de précharger les 25+ modules métier sur /connexion avant authentification
 * afin de garder le chargement initial sous 350 Ko et ne pas ralentir l'affichage.
 */
@Injectable({ providedIn: 'root' })
export class AuthenticatedPreloadingStrategy implements PreloadingStrategy {
  private readonly authService = inject(AuthService);

  preload(_route: Route, fn: () => Observable<unknown>): Observable<unknown> {
    return this.authService.isAuthenticated() ? fn() : of(null);
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withPreloading(AuthenticatedPreloadingStrategy)),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
