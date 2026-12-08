import { ApplicationConfig, ApplicationRef, Injectable, inject, isDevMode, provideZoneChangeDetection } from '@angular/core';
import { NavigationEnd, PreloadingStrategy, Route, Router, provideRouter, withPreloading } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { Observable, filter, first, of, race, timer } from 'rxjs';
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

function connexionAwareSwStrategy(): Observable<unknown> {
  const appRef = inject(ApplicationRef);
  const router = inject(Router);
  const stableOnce$ = appRef.isStable.pipe(first((stable) => stable));
  const onAuthScreen =
    typeof window !== 'undefined' &&
    (window.location.pathname.startsWith('/connexion') ||
      window.location.pathname.startsWith('/changer-mot-de-passe'));
  if (!onAuthScreen) {
    return race(stableOnce$, timer(30000));
  }
  const leftAuthScreen$ = router.events.pipe(
    filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd),
    filter(
      (ev) =>
        !ev.urlAfterRedirects.startsWith('/connexion') &&
        !ev.urlAfterRedirects.startsWith('/changer-mot-de-passe'),
    ),
  );
  return race(timer(4500), leftAuthScreen$);
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withPreloading(AuthenticatedPreloadingStrategy)),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: connexionAwareSwStrategy,
    }),
  ],
};
