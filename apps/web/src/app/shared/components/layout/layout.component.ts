import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, NavigationEnd } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { ScreenKey, getAuthorizedScreens, isKitchenOnlyRole } from '@residence-blue/shared';
import { AuthService } from '../../../core/services/auth.service';
import { LayoutStateService } from '../../../core/services/layout-state.service';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { HeaderComponent } from '../header/header.component';
import { ReservationModalComponent } from '../../../features/reservation-modal/reservation-modal.component';
import { ReservationModalService } from '../../../core/services/reservation-modal.service';

interface MobileNavItem {
  path?: string;
  action?: 'new-reservation';
  label: string;
  icon: string;
  colorClass?: string;
  screen?: ScreenKey;
  directorOnly?: boolean;
}

@Component({
  selector: 'app-layout',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, SidebarComponent, HeaderComponent, ReservationModalComponent],
  host: { class: 'block' },
  template: `
    <div class="min-h-screen bg-surface text-on-surface font-body-md text-body-md antialiased selection:bg-primary selection:text-on-primary flex flex-col md:block">
      <app-sidebar
        [mobileOpen]="mobileMenuOpen()"
        (closeMobile)="closeMobileMenu()"
      />
      <div class="md:pl-64 flex flex-col flex-1">
        @if (!isKitchenOnly()) {
          <app-header (menuToggle)="toggleMobileMenu()" />
        }
        <main
          role="main"
          [class]="
            isKitchenOnly()
              ? 'flex flex-col relative w-full bg-surface min-h-screen'
              : 'flex flex-col md:block relative w-full pt-16 pb-24 md:pt-20 md:pb-0 md:px-margin bg-surface min-h-screen md:min-h-0'
          "
        >
          <ng-content />
        </main>
      </div>

      <!-- Toast de confirmation -->
      @if (modalService?.feedbackMessage(); as toastMsg) {
        <div
          role="status"
          aria-live="polite"
          data-testid="reservation-toast"
          class="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 px-4 py-3 rounded-xl bg-teal-900 text-white text-sm font-semibold shadow-sm flex items-center gap-3"
        >
          <span>{{ toastMsg }}</span>
          <button
            type="button"
            (click)="modalService.clearFeedback()"
            class="text-white/80 hover:text-white text-xs font-bold px-2 py-1"
            aria-label="Fermer la notification"
          >
            ✕
          </button>
        </div>
      }

      <!-- Modal Nouvelle Réservation Réutilisable (chargée à la demande) -->
      @defer (when modalService?.isOpen(); prefetch on immediate) {
        @if (modalService?.isOpen()) {
          <app-reservation-modal />
        }
      } @loading (minimum 0ms) {
        @if (modalService?.isOpen()) {
          <div
            class="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 md:p-4"
            data-testid="reservation-modal-skeleton"
            role="status"
            aria-label="Chargement de la fenêtre de réservation"
          >
            <div class="w-full max-w-[960px] h-dvh md:h-[90dvh] md:rounded-2xl bg-white border border-slate-200 p-6 animate-pulse">
              <div class="h-6 w-48 bg-slate-200 rounded mb-4"></div>
              <div class="h-4 w-72 bg-slate-100 rounded mb-6"></div>
              <div class="h-32 w-full bg-slate-100 rounded mb-4"></div>
              <div class="h-32 w-full bg-slate-100 rounded"></div>
            </div>
          </div>
        }
      }

      <!-- Mobile Bottom Navigation (masquée si profil à 1 seul écran ou cuisine) -->
      @if (!isKitchenOnly() && !isSingleScreenProfile()) {
      <nav
        class="md:hidden fixed bottom-0 w-full z-40 pb-safe bg-surface-container-lowest/90 backdrop-blur-xl shadow-[0_-2px_12px_rgba(10,37,64,0.05)]"
        aria-label="Navigation mobile"
      >
        <div class="flex justify-around items-center h-[72px] px-1">
          @for (item of visibleMobileNavItems(); track item.label) {
            @if (item.action === 'new-reservation') {
              <button
                type="button"
                (click)="openNewReservation()"
                data-testid="mobile-nav-resas"
                [attr.aria-label]="item.label"
                [class]="
                  (item.colorClass || 'rb-menu-color-facturation') +
                  ' flex flex-col items-center justify-center flex-1 min-w-0 min-h-[48px] h-14 px-1 gap-1 text-on-surface-variant hover:text-primary transition-colors cursor-pointer bg-transparent border-0'
                "
              >
                <span
                  class="material-symbols-outlined w-6 h-6 text-[24px] leading-none flex items-center justify-center shrink-0"
                  style="color: var(--couleur-menu-item)"
                  aria-hidden="true"
                >{{ item.icon }}</span>
                <span class="text-xs sm:text-[13px] font-semibold leading-tight truncate max-w-full">{{ item.label }}</span>
              </button>
            } @else {
              <a
                [routerLink]="item.path"
                #rla="routerLinkActive"
                routerLinkActive
                [routerLinkActiveOptions]="{ exact: item.path === '/tableau-de-bord' }"
                [attr.aria-current]="rla.isActive ? 'page' : null"
                [attr.data-testid]="'mobile-nav-' + (item.path || '').replace('/', '')"
                [class]="
                  (item.colorClass || 'rb-menu-color-dashboard') +
                  (rla.isActive
                    ? ' flex flex-col items-center justify-center flex-1 min-w-0 min-h-[48px] h-14 px-1 gap-1 transition-colors text-primary font-semibold'
                    : ' flex flex-col items-center justify-center flex-1 min-w-0 min-h-[48px] h-14 px-1 gap-1 text-on-surface-variant hover:text-primary transition-colors')
                "
              >
                <span
                  class="material-symbols-outlined w-6 h-6 text-[24px] leading-none flex items-center justify-center shrink-0"
                  style="color: var(--couleur-menu-item)"
                  aria-hidden="true"
                >{{ item.icon }}</span>
                <span class="text-xs sm:text-[13px] font-semibold leading-tight truncate max-w-full">{{ item.label }}</span>
              </a>
            }
          }
        </div>
      </nav>
      }
    </div>
  `,
})
export class LayoutComponent implements OnDestroy {
  private readonly router = inject(Router, { optional: true });
  private readonly authService = inject(AuthService, { optional: true });
  private readonly layoutState = inject(LayoutStateService, { optional: true });
  readonly modalService = inject(ReservationModalService, { optional: true });
  readonly isKitchenOnly = computed(() => isKitchenOnlyRole(this.authService?.currentRole()));
  private readonly routerSub: Subscription | null = null;
  private readonly localMobileMenuOpen = signal(false);
  readonly mobileMenuOpen = computed(() =>
    this.layoutState ? this.layoutState.mobileMenuOpen() : this.localMobileMenuOpen(),
  );

  toggleMobileMenu(): void {
    if (this.layoutState) {
      this.layoutState.toggleMobileMenu();
    } else {
      this.localMobileMenuOpen.update((v) => !v);
    }
  }

  closeMobileMenu(): void {
    if (this.layoutState) {
      this.layoutState.closeMobileMenu();
    } else {
      this.localMobileMenuOpen.set(false);
    }
  }

  readonly isSingleScreenProfile = computed(() => {
    const user = this.authService?.currentUser();
    if (!user || this.isKitchenOnly() || this.authService?.isDirector()) return false;
    return getAuthorizedScreens(user).length <= 1;
  });

  readonly mobileNavItems: MobileNavItem[] = [
    { path: '/tableau-de-bord', label: 'Bord', icon: 'dashboard', colorClass: 'rb-menu-color-dashboard', screen: 'accueil' },
    { path: '/planning', label: 'Planning', icon: 'calendar_month', colorClass: 'rb-menu-color-planning', screen: 'planning' },
    { path: '/chambres', label: 'Chambres', icon: 'bed', colorClass: 'rb-menu-color-rooms', screen: 'chambres' },
    { action: 'new-reservation', label: 'Résas', icon: 'book_online', colorClass: 'rb-menu-color-facturation', screen: 'planning' },
    { path: '/parametres', label: 'Plus', icon: 'widgets', colorClass: 'rb-menu-color-rapports', directorOnly: true },
  ];

  openNewReservation(): void {
    this.closeMobileMenu();
    this.modalService?.open();
  }

  readonly visibleMobileNavItems = computed(() => {
    if (!this.authService?.currentUser()) return [];
    return this.mobileNavItems.filter((item) => {
      if (item.directorOnly) return this.authService?.isDirector() ?? false;
      if (item.screen) return this.authService?.hasScreen(item.screen, 'LECTURE') ?? false;
      return true;
    });
  });

  constructor() {
    if (this.router && this.modalService) {
      this.routerSub = this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe((e) => {
          this.closeMobileMenu();
          if (e.urlAfterRedirects?.includes('/reservations/nouvelle') || e.url?.includes('/reservations/nouvelle')) {
            this.modalService?.open();
          }
        });
      if (typeof window !== 'undefined' && window.location.pathname.includes('/reservations/nouvelle')) {
        this.modalService.open();
      }
    }
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
  }
}
