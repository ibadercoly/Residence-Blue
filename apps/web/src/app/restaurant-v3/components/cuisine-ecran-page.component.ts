import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  NOT_PLANNED_TODAY_MESSAGE,
  RestaurantOrderV3,
  SeminarKitchenTodayDto,
  isKitchenOnlyRole,
} from '@residence-blue/shared';
import { AuthService } from '../../core/services/auth.service';
import { DailyStaffService } from '../../core/services/daily-staff.service';
import { LayoutStateService } from '../../core/services/layout-state.service';
import { SeminarService } from '../../core/services/seminar.service';
import { ThemeService } from '../../core/services/theme.service';
import { ModalShellComponent } from '../../shared/components/modal-shell/modal-shell.component';
import {
  computePrepCountdown,
  elapsedMinutesSince,
  formatOrderTime,
} from '../models/restaurant-v3.model';
import { RestaurantV3Service } from '../services/restaurant-v3.service';

type CuisineFilter = 'ALL' | 'ROOM' | 'TABLE' | 'TAKEAWAY';
type AcceptSubStep = 'ASK' | 'DURATION' | 'KEYPAD' | 'MISSING';

interface NewOrderBanner {
  orderId: string;
  label: string;
}

const PRESET_DURATIONS = [10, 15, 20, 30, 45] as const;
const UNAVAILABLE_REASONS = ['Plus de stock', 'Cuisson impossible', 'Autre'] as const;

@Component({
  selector: 'app-cuisine-ecran-page',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      @keyframes rb-cuisine-flash {
        0%,
        100% {
          opacity: 1;
        }
        50% {
          opacity: 0.45;
        }
      }
      .rb-cuisine-new-flash {
        animation: rb-cuisine-flash 0.55s ease-in-out 1;
      }
      @media (prefers-reduced-motion: reduce) {
        .rb-cuisine-new-flash {
          animation: none;
        }
      }
    `,
  ],
  template: `
    <div
      [class]="
        isKitchenOnly()
          ? 'h-[100dvh] max-md:h-auto max-md:min-h-[100dvh] w-full overflow-hidden max-md:overflow-y-auto flex flex-col bg-surface text-on-surface select-none'
          : 'h-[calc(100dvh-5rem)] max-md:h-auto max-md:min-h-[calc(100dvh-10rem)] w-full overflow-hidden max-md:overflow-y-auto flex flex-col bg-surface text-on-surface select-none md:rounded-2xl md:border md:border-outline-variant/40'
      "
      data-testid="cuisine-ecran-root"
    >
      @if (checkingDayStatus()) {
        <div class="flex-1 flex items-center justify-center p-6 text-lg font-semibold text-on-surface-variant">
          Vérification de votre service du jour...
        </div>
      } @else if (isOffDuty()) {
        @if (isKitchenOnly()) {
          <header
            class="min-h-[64px] shrink-0 bg-primary text-on-primary px-3 lg:px-5 flex items-center justify-between gap-2"
            data-testid="cuisine-off-duty-topbar"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                (click)="toggleMobileMenu()"
                data-testid="mobile-menu-toggle"
                aria-label="Ouvrir le menu principal"
                class="md:hidden w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-on-primary/15 hover:bg-on-primary/25 text-on-primary flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-on-primary/60"
              >
                <span class="material-symbols-outlined text-[24px]" aria-hidden="true">menu</span>
              </button>
              <span class="material-symbols-outlined text-[26px]" aria-hidden="true">chef_hat</span>
              <span class="text-xl font-bold tracking-tight whitespace-nowrap">Cuisine</span>
            </div>
            <button
              type="button"
              (click)="toggleTheme()"
              data-testid="theme-toggle"
              [attr.aria-label]="isDarkMode() ? 'Passer au mode clair' : 'Passer au mode nuit'"
              [attr.aria-pressed]="isDarkMode()"
              [title]="isDarkMode() ? 'Mode clair' : 'Mode nuit'"
              class="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-on-primary/15 hover:bg-on-primary/25 text-on-primary font-bold text-sm inline-flex items-center justify-center whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-on-primary/60"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                {{ isDarkMode() ? 'light_mode' : 'dark_mode' }}
              </span>
            </button>
          </header>
        }
        <main
          class="flex-1 flex flex-col items-center justify-center p-6 text-center gap-6 max-w-xl mx-auto"
          data-testid="staff-off-duty-screen"
          role="status"
        >
          <span class="material-symbols-outlined text-[72px] text-primary" aria-hidden="true">
            event_busy
          </span>
          <h1 class="text-2xl sm:text-3xl font-bold text-on-surface leading-snug">
            {{ offDutyMessage() }}
          </h1>
          @if (canDeclareUnavailable()) {
            <button
              type="button"
              (click)="declareUnavailableToday()"
              [disabled]="dailyStaff?.saving()"
              data-testid="btn-declare-unavailable"
              class="min-h-[48px] px-6 rounded-xl border-2 border-rose-700 bg-rose-50 hover:bg-rose-100 text-rose-900 text-base font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">event_busy</span>
              <span>Je ne viendrai pas</span>
            </button>
          }
          @if (isKitchenOnly()) {
            <button
              type="button"
              (click)="logout()"
              data-testid="btn-off-duty-logout"
              class="min-h-[48px] px-6 rounded-xl border-2 border-outline-variant bg-surface-container-lowest hover:bg-surface-container text-on-surface text-base font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">logout</span>
              <span>Se déconnecter</span>
            </button>
          }
        </main>
      } @else {
      <!-- 1. Barre du haut (>= 72 px, 3 zones Flexbox distinctes, wrap propre si écran étroit) -->
      <header
        class="min-h-[72px] shrink-0 bg-primary text-on-primary px-2.5 2xl:px-5 py-2.5 flex flex-wrap items-center justify-between gap-x-2.5 2xl:gap-x-6 gap-y-2.5 max-w-full"
        data-testid="cuisine-topbar"
      >
        <!-- ZONE GAUCHE : toque, titre "Cuisine" et heure HH:mm -->
        <div
          class="flex items-center gap-1.5 2xl:gap-2 shrink-0 whitespace-nowrap"
          data-testid="cuisine-header-left"
        >
          @if (isKitchenOnly()) {
            <button
              type="button"
              (click)="toggleMobileMenu()"
              data-testid="mobile-menu-toggle"
              aria-label="Ouvrir le menu principal"
              class="md:hidden w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-on-primary/15 hover:bg-on-primary/25 text-on-primary flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-on-primary/60"
            >
              <span class="material-symbols-outlined text-[24px]" aria-hidden="true">menu</span>
            </button>
          }
          <span class="material-symbols-outlined text-[22px] 2xl:text-[26px] shrink-0" aria-hidden="true">chef_hat</span>
          <h1 class="text-base 2xl:text-xl font-bold tracking-tight whitespace-nowrap shrink-0">Cuisine</h1>
          <span
            class="text-sm 2xl:text-xl font-bold tabular-nums px-2 2xl:px-2.5 py-1 rounded-xl bg-on-primary/15 whitespace-nowrap shrink-0"
            data-testid="cuisine-clock"
            aria-label="Heure actuelle"
          >
            {{ currentClock() }}
          </span>
        </div>

        <!-- ZONE CENTRE : filtres par type -->
        <nav
          class="flex flex-wrap sm:flex-nowrap items-center gap-1.5 2xl:gap-2.5 shrink-0 max-w-full"
          aria-label="Filtrer les commandes"
          data-testid="cuisine-header-filters"
        >
          @for (f of filters; track f.id) {
            <button
              type="button"
              (click)="setFilter(f.id)"
              [attr.data-testid]="'cuisine-filter-' + f.id"
              [attr.aria-pressed]="activeFilter() === f.id"
              [class]="
                activeFilter() === f.id
                  ? 'min-h-[44px] px-2 2xl:px-3.5 rounded-xl bg-on-primary text-primary font-bold text-xs 2xl:text-sm whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-on-primary/60'
                  : 'min-h-[44px] px-2 2xl:px-3.5 rounded-xl bg-on-primary/15 text-on-primary font-semibold text-xs 2xl:text-sm whitespace-nowrap shrink-0 hover:bg-on-primary/25 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-on-primary/60'
              "
            >
              {{ f.label }}
            </button>
          }
        </nav>

        <!-- ZONE DROITE : compteur, SSE, Son, Mode nuit, Terminer ma journée -->
        <div
          class="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 shrink-0 max-w-full"
          data-testid="cuisine-header-right"
        >
          <span
            class="px-2 2xl:px-2.5 py-1.5 rounded-xl bg-on-primary/15 font-bold text-xs 2xl:text-[13px] whitespace-nowrap shrink-0"
            data-testid="cuisine-active-count"
          >
            {{ activeOrdersCount() }}
            {{ activeOrdersCount() > 1 ? 'commandes en cours' : 'commande en cours' }}
          </span>

          @if (restaurant.sseConnected() && restaurant.isOnline()) {
            <span
              class="inline-flex items-center gap-1.5 px-2 2xl:px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-xs 2xl:text-[13px] whitespace-nowrap shrink-0"
              data-testid="cuisine-sse-status"
              role="status"
            >
              <span class="w-2 h-2 rounded-full bg-white" aria-hidden="true"></span>
              En direct
            </span>
          } @else {
            <span
              class="inline-flex items-center gap-1.5 px-2 2xl:px-2.5 py-1.5 rounded-xl bg-error text-on-error font-bold text-xs 2xl:text-[13px] whitespace-nowrap shrink-0"
              data-testid="cuisine-sse-status"
              role="alert"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">wifi_off</span>
              Connexion perdue, reconnexion...
            </span>
          }

          <button
            type="button"
            (click)="restaurant.toggleSound()"
            [attr.aria-pressed]="restaurant.soundEnabled()"
            data-testid="cuisine-sound-toggle"
            class="min-h-[44px] px-2 2xl:px-2.5 rounded-xl bg-on-primary/15 hover:bg-on-primary/25 text-on-primary font-bold text-xs 2xl:text-[13px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-on-primary/60"
          >
            <span class="material-symbols-outlined text-[18px] 2xl:text-[20px]" aria-hidden="true">
              {{ restaurant.soundEnabled() ? 'volume_up' : 'volume_off' }}
            </span>
            <span>Son</span>
          </button>

          <button
            type="button"
            (click)="toggleTheme()"
            data-testid="theme-toggle"
            [attr.aria-label]="isDarkMode() ? 'Passer au mode clair' : 'Passer au mode nuit'"
            [attr.aria-pressed]="isDarkMode()"
            [title]="isDarkMode() ? 'Mode clair' : 'Mode nuit'"
            class="min-h-[44px] min-w-[44px] px-2 2xl:px-2.5 rounded-xl bg-on-primary/15 hover:bg-on-primary/25 text-on-primary font-bold text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-on-primary/60"
          >
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
              {{ isDarkMode() ? 'light_mode' : 'dark_mode' }}
            </span>
          </button>

          @if (canShowEndMyDay()) {
            <button
              type="button"
              (click)="openEndMyDayModal()"
              data-testid="btn-end-my-day"
              class="min-h-[44px] px-2 2xl:px-2.5 rounded-xl bg-on-primary/20 hover:bg-on-primary/30 text-on-primary border border-on-primary/40 font-bold text-xs 2xl:text-[13px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-on-primary/60"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>
              <span>Terminer ma journée</span>
            </button>
          }
        </div>
      </header>

      <!-- Information séminaire du jour (hors flux commandes, jamais de nom ni de prix) -->
      @if (seminarToday(); as sem) {
        @if (sem.hasSeminar && (sem.lunchLine || sem.coffeeBadge)) {
          <div
            class="shrink-0 bg-amber-50 border-b border-amber-300 text-amber-950 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2"
            data-testid="cuisine-seminar-banner"
            role="status"
          >
            @if (sem.lunchLine) {
              <div class="flex items-center gap-2 text-base lg:text-lg font-extrabold" data-testid="cuisine-seminar-lunch-line">
                <span class="material-symbols-outlined text-[22px] text-amber-800" aria-hidden="true">restaurant</span>
                <span>{{ sem.lunchLine }}</span>
              </div>
            }
            @if (sem.coffeeBadge) {
              <span
                class="inline-flex items-center gap-1.5 rounded-full bg-amber-200/80 border border-amber-400 px-3 py-1 text-sm lg:text-base font-extrabold text-amber-950"
                data-testid="cuisine-seminar-coffee-badge"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">coffee</span>
                <span>{{ sem.coffeeBadge }}</span>
              </span>
            }
          </div>
        }
      }

      <!-- Bandeau nouvelle commande -->
      @if (newOrderBanner(); as banner) {
        <div
          class="shrink-0 bg-secondary-container text-on-secondary-container px-5 py-2.5 flex items-center justify-between gap-4 border-b border-outline-variant/40 rb-cuisine-new-flash"
          role="status"
          aria-live="polite"
          data-testid="cuisine-new-order-banner"
        >
          <div class="flex items-center gap-3 text-xl font-bold">
            <span class="material-symbols-outlined text-[28px]" aria-hidden="true">notifications_active</span>
            <span>Nouvelle commande, {{ banner.label }}</span>
          </div>
          <div class="flex items-center gap-4">
            <button
              type="button"
              (click)="openBannerOrder(banner.orderId)"
              data-testid="cuisine-new-order-view-btn"
              class="min-h-[48px] px-5 rounded-xl bg-primary text-on-primary font-bold text-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
            >
              Voir
            </button>
            <button
              type="button"
              (click)="dismissBanner()"
              aria-label="Fermer l'alerte"
              class="min-h-[48px] min-w-[48px] rounded-xl border border-on-secondary-container/30 font-bold text-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
            >
              ✕
            </button>
          </div>
        </div>
      }

      @if (restaurant.errorMessage(); as err) {
        <div
          class="shrink-0 bg-error-container text-on-error-container px-5 py-2 font-semibold text-base flex items-center justify-between"
          role="alert"
        >
          <span>{{ err }}</span>
        </div>
      }

      <!-- Corps principal : colonne gauche (360 px) + panneau droit -->
      <div class="flex-1 min-h-0 flex max-[900px]:flex-col gap-4 max-md:gap-3 p-4 max-md:p-2.5 overflow-hidden max-md:overflow-visible">
        <!-- 2. Colonne de gauche (360 px en paysage, sous le panneau droit en portrait) -->
        <aside
          class="min-[1150px]:w-[360px] min-[900px]:w-[280px] shrink-0 max-[900px]:order-2 flex flex-col gap-3 min-h-0 overflow-hidden bg-surface-container-low rounded-2xl p-4 border border-outline-variant/40"
          aria-label="File d'attente des commandes"
          data-testid="cuisine-queue-column"
        >
          <h2 class="text-lg font-bold text-on-surface-variant shrink-0">
            Ensuite, dans l'ordre d'arrivée
          </h2>

          @if (nextOrders().length === 0) {
            <div
              class="flex-1 flex items-center justify-center text-center text-on-surface-variant text-lg font-medium px-2"
              data-testid="cuisine-queue-empty"
            >
              Aucune autre commande en attente
            </div>
          } @else {
            <div class="flex flex-col max-[900px]:grid max-[900px]:grid-cols-2 gap-3 min-h-0 overflow-hidden">
              @for (ord of visibleQueueOrders(); track ord.id) {
                <button
                  type="button"
                  (click)="selectOrder(ord.id)"
                  [attr.data-testid]="'cuisine-queue-card-' + ord.id"
                  [class]="queueCardClasses(ord)"
                >
                  <div class="flex items-center justify-between gap-2 w-full">
                    <span class="inline-flex items-center gap-2 font-bold text-xl truncate">
                      <span class="material-symbols-outlined text-[24px]" aria-hidden="true">
                        {{ destinationIcon(ord) }}
                      </span>
                      <span class="truncate">{{ destinationLabel(ord) }}</span>
                    </span>
                    <span
                      class="shrink-0 px-2.5 py-1 rounded-full text-sm font-bold bg-surface-container text-on-surface-variant"
                    >
                      il y a {{ waitMinutes(ord) }} min
                    </span>
                  </div>

                  <p class="text-base text-on-surface-variant line-clamp-1 text-left w-full">
                    {{ summarizeDishes(ord) }}
                  </p>

                  <div class="flex items-center justify-between gap-2 w-full flex-wrap">
                    @if (isReadyOrder(ord)) {
                      <span class="inline-flex items-center gap-1.5 text-base font-bold text-emerald-800">
                        <span class="material-symbols-outlined text-[20px]" aria-hidden="true">check_circle</span>
                        Prête · L'assistant va la servir
                      </span>
                    } @else {
                      <span class="text-base font-bold text-primary">
                        {{ statusFullLabel(ord) }}
                      </span>
                    }
                    @if (!ord.targetUserId && ord.priseEnChargeByName) {
                      <span
                        [attr.data-testid]="'cuisine-taken-by-' + ord.id"
                        class="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-950 border border-amber-300 text-xs font-bold"
                      >
                        Pris par {{ ord.priseEnChargeByName }}
                      </span>
                    } @else if (ord.targetUserId && ord.targetUserId === currentUserId()) {
                      <span
                        [attr.data-testid]="'cuisine-targeted-me-' + ord.id"
                        class="px-2 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/30 text-xs font-bold"
                      >
                        Pour vous
                      </span>
                    }
                  </div>
                </button>
              }

              @if (overflowQueueCount() > 0) {
                <div
                  class="min-h-[64px] rounded-xl bg-surface-container px-4 py-3 flex items-center justify-center text-lg font-bold text-on-surface-variant border border-outline-variant/50"
                  data-testid="cuisine-queue-overflow"
                >
                  + {{ overflowQueueCount() }}
                  {{ overflowQueueCount() > 1 ? 'autres commandes' : 'autre commande' }}
                </div>
              }
            </div>
          }
        </aside>

        <!-- 3. Panneau de droite : commande en cours de traitement -->
        <section
          class="flex-1 min-w-0 min-h-0 max-md:flex-none max-md:max-h-[calc(100dvh-1rem)] max-[900px]:order-1 bg-surface-container-lowest rounded-2xl p-5 max-md:p-3.5 lg:p-6 border border-outline-variant/40 flex flex-col justify-between gap-4 max-md:gap-3 overflow-hidden"
          aria-label="Commande sélectionnée"
          data-testid="cuisine-detail-panel"
        >
          @if (!activeOrder(); as _empty) {
            <!-- État vide -->
            <div
              class="flex-1 flex flex-col items-center justify-center text-center gap-4 px-6"
              data-testid="cuisine-empty-state"
            >
              <span
                class="material-symbols-outlined text-[80px] text-primary"
                aria-hidden="true"
              >
                chef_hat
              </span>
              <h2 class="text-3xl font-bold text-on-surface">
                Aucune commande pour le moment
              </h2>
              <p class="text-xl text-on-surface-variant max-w-lg">
                Les nouvelles commandes apparaissent ici automatiquement
              </p>
            </div>
          } @else {
            @let order = activeOrder()!;

            <!-- En-tête commande + frise 1. Accepter, 2. Préparer, 3. Prête -->
            <div class="shrink-0 flex flex-col gap-3 max-md:gap-2">
              <div class="flex flex-wrap items-center justify-between gap-3 max-md:gap-2">
                <div class="flex items-center gap-3 max-md:gap-2 min-w-0">
                  <span
                    class="material-symbols-outlined text-[44px] max-md:text-[30px] text-primary shrink-0"
                    aria-hidden="true"
                  >
                    {{ destinationIcon(order) }}
                  </span>
                  <h2
                    class="text-[52px] max-[900px]:text-[34px] max-md:text-[26px] leading-[1.08] font-bold text-on-surface truncate"
                    data-testid="cuisine-active-destination"
                  >
                    {{ destinationLabel(order) }}
                  </h2>
                </div>

                <div class="flex items-center gap-2 flex-wrap shrink-0">
                  @if (!order.targetUserId && order.priseEnChargeByName) {
                    <span
                      [attr.data-testid]="'cuisine-detail-taken-by-' + order.id"
                      class="px-3.5 py-1.5 rounded-full bg-amber-100 border border-amber-300 text-amber-950 text-base font-bold"
                    >
                      Pris par {{ order.priseEnChargeByName }}
                    </span>
                  } @else if (order.targetUserId && order.targetUserId === currentUserId()) {
                    <span class="px-3.5 py-1.5 rounded-full bg-primary/10 border border-primary/30 text-primary text-base font-bold">
                      Pour vous
                    </span>
                  }
                  <span
                    class="px-4 max-md:px-3 py-2 max-md:py-1 rounded-full bg-surface-container text-on-surface-variant text-lg max-md:text-sm font-bold shrink-0"
                    data-testid="cuisine-active-received"
                  >
                    Reçue il y a {{ waitMinutes(order) }} min
                  </span>
                </div>
              </div>

              <!-- Frise 1. Accepter, 2. Préparer, 3. Prête -->
              <ol
                class="grid grid-cols-3 gap-3 max-md:gap-1.5"
                aria-label="Étapes de préparation"
                data-testid="cuisine-active-timeline"
              >
                <li [class]="timelineStepClass(order, 1)">1. Accepter</li>
                <li [class]="timelineStepClass(order, 2)">2. Préparer</li>
                <li [class]="timelineStepClass(order, 3)">3. Prête</li>
              </ol>
            </div>

            <!-- Liste des plats (ou sélection plats indisponibles si acceptStep === 'MISSING') -->
            @if (isAcceptableOrder(order) && acceptStep() === 'MISSING') {
              <div
                class="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto"
                data-testid="cuisine-missing-panel"
              >
                <!-- 1. En-tête du panneau : titre en rouge + bouton fermer (X) -->
                <div class="shrink-0 flex items-center justify-between gap-3">
                  <p
                    class="text-lg sm:text-xl font-bold text-error leading-snug"
                    data-testid="cuisine-missing-title"
                  >
                    Cochez le ou les plats indisponibles :
                  </p>
                  <button
                    type="button"
                    (click)="cancelAcceptSubStep()"
                    data-testid="cuisine-missing-close"
                    aria-label="Fermer le panneau plat indisponible"
                    class="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border border-outline-variant bg-surface-container-low hover:bg-surface-container text-on-surface flex items-center justify-center shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40"
                  >
                    <span class="material-symbols-outlined text-[24px]" aria-hidden="true">close</span>
                  </button>
                </div>

                <!-- 2. Liste des plats : pleine largeur, défilement vertical interne si nombreux plats -->
                <div
                  class="flex-1 min-h-[140px] w-full flex flex-col gap-2.5 overflow-y-auto pr-1"
                  data-testid="cuisine-missing-dishes-list"
                >
                  @for (line of order.items; track line.id) {
                    <button
                      type="button"
                      (click)="toggleMissingLine(line.id)"
                      [attr.data-testid]="'cuisine-missing-line-' + line.id"
                      [attr.aria-pressed]="missingLineIds().includes(line.id)"
                      [class]="
                        missingLineIds().includes(line.id)
                          ? 'min-h-[56px] w-full px-4 py-3 rounded-xl border-2 border-error bg-error-container text-on-error-container flex items-center justify-between gap-3 text-left font-bold text-lg sm:text-xl shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-error/40'
                          : 'min-h-[56px] w-full px-4 py-3 rounded-xl border-2 border-outline-variant bg-surface-container-low hover:bg-surface-container text-on-surface flex items-center justify-between gap-3 text-left font-semibold text-lg sm:text-xl shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40'
                      "
                    >
                      <span class="material-symbols-outlined text-[28px] shrink-0" aria-hidden="true">
                        {{
                          missingLineIds().includes(line.id)
                            ? 'check_box'
                            : 'check_box_outline_blank'
                        }}
                      </span>
                      <span class="flex-1 min-w-0 truncate">{{ line.name }}</span>
                      <span
                        [class]="
                          missingLineIds().includes(line.id)
                            ? 'shrink-0 px-3 py-1 rounded-full bg-error text-on-error text-base font-bold tabular-nums'
                            : 'shrink-0 px-3 py-1 rounded-full bg-surface-container-high text-on-surface text-base font-bold tabular-nums'
                        "
                      >
                        × {{ line.quantity }}
                      </span>
                    </button>
                  }
                </div>

                <!-- 3. Choix du motif : grille claire (2 colonnes 50/50 + Autre pleine largeur) -->
                <div class="shrink-0 flex flex-col gap-3">
                  <div
                    class="grid grid-cols-2 gap-2.5 w-full"
                    data-testid="cuisine-missing-reasons"
                  >
                    @for (reason of unavailableReasons; track reason) {
                      <button
                        type="button"
                        (click)="selectMissingReason(reason)"
                        [attr.data-testid]="'cuisine-missing-reason-' + reason"
                        [attr.aria-pressed]="missingReasonPreset() === reason"
                        [class]="
                          (reason === 'Autre' ? 'col-span-2 ' : '') +
                          (missingReasonPreset() === reason
                            ? 'min-h-[52px] px-4 rounded-xl bg-primary text-on-primary border-2 border-primary font-bold text-base sm:text-lg cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50'
                            : 'min-h-[52px] px-4 rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface border-2 border-outline-variant font-semibold text-base sm:text-lg cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50')
                        "
                      >
                        {{ reason }}
                      </button>
                    }

                    @if (missingReasonPreset() === 'Autre') {
                      <input
                        type="text"
                        [(ngModel)]="missingReasonCustom"
                        placeholder="Précisez le motif..."
                        data-testid="cuisine-missing-custom-input"
                        class="col-span-2 min-h-[52px] w-full px-4 rounded-xl border-2 border-outline bg-surface text-on-surface text-lg font-medium"
                      />
                    }
                  </div>

                  <!-- 4. Boutons d'action : Retour (30%) et Prévenir l'assistant (70%) -->
                  <div
                    class="grid grid-cols-10 gap-3 w-full"
                    data-testid="cuisine-missing-actions"
                  >
                    <button
                      type="button"
                      (click)="cancelAcceptSubStep()"
                      data-testid="cuisine-missing-cancel"
                      class="col-span-3 min-h-[56px] sm:min-h-[64px] px-3 rounded-xl border-2 border-outline bg-surface-container-lowest hover:bg-surface-container text-on-surface font-bold text-lg sm:text-xl cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
                    >
                      Retour
                    </button>
                    <button
                      type="button"
                      [disabled]="missingLineIds().length === 0 || restaurant.busyAction()"
                      (click)="submitMissingDishes(order)"
                      data-testid="cuisine-missing-submit"
                      class="col-span-7 min-h-[56px] sm:min-h-[64px] px-4 rounded-xl bg-error hover:bg-error/90 text-on-error font-bold text-lg sm:text-xl disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-error/50"
                    >
                      Prévenir l'assistant
                    </button>
                  </div>
                </div>
              </div>
            } @else {
              <!-- Liste des plats normale (défilement interne sur mobile pour garder les boutons fixes en bas) -->
              <ul
                class="flex-1 min-h-0 max-md:max-h-[30dvh] max-md:justify-start max-md:overflow-y-auto flex flex-col justify-center gap-2.5 overflow-hidden pr-1"
                data-testid="cuisine-active-dishes"
              >
                @for (line of order.items; track line.id) {
                  <li
                    class="flex items-center gap-4 max-md:gap-3 min-w-0 shrink-0"
                    [attr.data-testid]="'cuisine-active-line-' + line.id"
                  >
                    <span
                      class="w-12 h-12 max-md:w-10 max-md:h-10 rounded-full bg-primary text-on-primary text-2xl max-md:text-lg font-bold flex items-center justify-center shrink-0"
                    >
                      {{ line.quantity }}
                    </span>
                    <div class="flex flex-wrap items-center gap-2.5 min-w-0">
                      <span
                        [style.fontSize.px]="dishFontSizePx(order.items.length)"
                        [class]="
                          line.isUnavailable
                            ? 'font-bold leading-tight line-through text-error max-md:!text-xl'
                            : 'font-bold leading-tight text-on-surface max-md:!text-xl'
                        "
                      >
                        {{ line.name }}
                      </span>
                      @if (line.notes) {
                        <span
                          class="px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container text-lg max-md:text-sm font-bold"
                        >
                          {{ line.notes }}
                        </span>
                      }
                      @if (line.isUnavailable) {
                        <span
                          class="px-3 py-1 rounded-full bg-error-container text-on-error-container text-lg max-md:text-sm font-bold"
                        >
                          Indisponible
                        </span>
                      }
                    </div>
                  </li>
                }
              </ul>

              <!-- Actions selon les 3 états -->
              <div class="shrink-0 flex flex-col gap-3 max-md:gap-2">
                @if (isAcceptableOrder(order)) {
                  @if (acceptStep() === 'ASK') {
                    <p class="text-2xl max-md:text-lg font-bold text-on-surface">
                      Avez-vous tous les plats ?
                    </p>
                    <div
                      class="flex flex-col md:flex-row gap-2.5 md:gap-4 w-full"
                      data-testid="cuisine-accept-actions"
                    >
                      <button
                        type="button"
                        (click)="acceptStep.set('DURATION')"
                        data-testid="cuisine-btn-all-available"
                        class="w-full md:flex-1 min-h-[56px] h-[56px] md:h-[84px] px-4 rounded-xl md:rounded-2xl bg-primary text-on-primary font-bold text-lg md:text-[26px] inline-flex items-center justify-center gap-2.5 md:gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
                      >
                        <span class="material-symbols-outlined text-[24px] md:text-[32px]" aria-hidden="true">
                          check_circle
                        </span>
                        Oui, tout est là
                      </button>
                      <button
                        type="button"
                        (click)="openMissingPanel()"
                        data-testid="cuisine-btn-missing-dish"
                        class="w-full md:flex-1 min-h-[56px] h-[56px] md:h-[84px] px-4 rounded-xl md:rounded-2xl border-2 border-error text-error bg-surface-container-lowest font-bold text-lg md:text-[26px] inline-flex items-center justify-center gap-2.5 md:gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-error/40"
                      >
                        <span class="material-symbols-outlined text-[24px] md:text-[32px]" aria-hidden="true">
                          error_outline
                        </span>
                        Il manque un plat
                      </button>
                    </div>
                  } @else if (acceptStep() === 'DURATION') {
                    <div class="flex items-center justify-between gap-4">
                      <p class="text-2xl font-bold text-on-surface">
                        Prête dans combien de temps ?
                      </p>
                      <button
                        type="button"
                        (click)="acceptStep.set('ASK')"
                        data-testid="cuisine-duration-back"
                        class="min-h-[64px] px-5 rounded-xl border border-outline text-on-surface font-bold text-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
                      >
                        Retour
                      </button>
                    </div>
                    <div class="grid grid-cols-3 lg:grid-cols-6 gap-4">
                      @for (m of presetDurations; track m) {
                        <button
                          type="button"
                          [disabled]="restaurant.busyAction()"
                          (click)="startPreparation(order.id, m)"
                          [attr.data-testid]="'cuisine-prep-' + m"
                          class="h-[72px] px-2 rounded-2xl bg-primary text-on-primary font-bold text-[17px] whitespace-nowrap disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
                        >
                          {{ m }} min
                        </button>
                      }
                      <button
                        type="button"
                        (click)="openKeypad()"
                        data-testid="cuisine-prep-other"
                        class="h-[72px] px-2 rounded-2xl border-2 border-primary text-primary bg-surface-container-lowest font-bold text-[17px] whitespace-nowrap focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
                      >
                        Autre
                      </button>
                    </div>
                  } @else if (acceptStep() === 'KEYPAD') {
                    <div
                      class="bg-surface-container-low rounded-2xl p-4 border border-outline-variant/50 flex flex-col gap-3"
                      data-testid="cuisine-keypad"
                    >
                      <div class="flex items-center justify-between gap-4">
                        <span class="text-2xl font-bold text-on-surface">
                          Durée personnalisée :
                          <span class="text-primary tabular-nums">
                            {{ keypadValue() || '0' }} min
                          </span>
                        </span>
                        <button
                          type="button"
                          (click)="acceptStep.set('DURATION')"
                          class="min-h-[64px] px-5 rounded-xl border border-outline font-bold text-xl"
                        >
                          Retour
                        </button>
                      </div>
                      <div class="grid grid-cols-6 gap-3">
                        @for (digit of keypadDigits; track digit) {
                          <button
                            type="button"
                            (click)="appendKeypadDigit(digit)"
                            [attr.data-testid]="'cuisine-key-' + digit"
                            class="min-h-[64px] rounded-xl bg-surface-container-lowest border border-outline-variant text-2xl font-bold text-on-surface focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
                          >
                            {{ digit }}
                          </button>
                        }
                        <button
                          type="button"
                          (click)="clearKeypad()"
                          data-testid="cuisine-key-clear"
                          class="min-h-[64px] px-2 rounded-xl bg-surface-container text-base xl:text-lg font-bold text-on-surface-variant whitespace-nowrap"
                        >
                          Effacer
                        </button>
                        <button
                          type="button"
                          [disabled]="keypadMinutes() < 1 || restaurant.busyAction()"
                          (click)="startPreparation(order.id, keypadMinutes())"
                          data-testid="cuisine-key-confirm"
                          class="min-h-[64px] px-2 rounded-xl bg-primary text-on-primary text-base xl:text-lg font-bold whitespace-nowrap disabled:opacity-45"
                        >
                          Valider
                        </button>
                      </div>
                    </div>
                  }
                } @else if (isInPreparationOrder(order)) {
                  @let countdown = orderCountdown(order);
                  <div class="flex flex-wrap items-center justify-between gap-4">
                    <!-- Compte à rebours circulaire -->
                    <div class="flex items-center gap-4" data-testid="cuisine-countdown-box">
                      <div class="relative w-20 h-20 shrink-0 flex items-center justify-center">
                        <svg class="w-20 h-20 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
                          <circle
                            cx="40"
                            cy="40"
                            r="34"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="7"
                            class="text-surface-container-high"
                          />
                          <circle
                            cx="40"
                            cy="40"
                            r="34"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="7"
                            stroke-linecap="round"
                            [attr.stroke-dasharray]="213.6"
                            [attr.stroke-dashoffset]="countdownDashOffset(order)"
                            [class]="countdown.isOverdue ? 'text-error' : 'text-primary'"
                          />
                        </svg>
                        <span
                          [class]="
                            countdown.isOverdue
                              ? 'absolute text-xl font-bold text-error tabular-nums'
                              : 'absolute text-xl font-bold text-primary tabular-nums'
                          "
                        >
                          {{ countdown.isOverdue ? '+' + countdown.minutesLate : countdown.minutesRemaining }}m
                        </span>
                      </div>

                      <div>
                        @if (countdown.isOverdue) {
                          <p
                            class="text-2xl font-bold text-error inline-flex items-center gap-2"
                            data-testid="cuisine-overdue-label"
                          >
                            <span class="material-symbols-outlined text-[28px]" aria-hidden="true">
                              warning
                            </span>
                            En retard de {{ countdown.minutesLate }} min
                          </p>
                        } @else {
                          <p class="text-2xl font-bold text-on-surface" data-testid="cuisine-remaining-label">
                            {{ countdown.minutesRemaining }} min restantes, prête vers
                            {{ formatReadyTime(order.heureFinPrevue) }}
                          </p>
                        }
                      </div>
                    </div>

                    <div class="flex items-center gap-4">
                      <button
                        type="button"
                        [disabled]="restaurant.busyAction()"
                        (click)="addFiveMinutes(order.id)"
                        data-testid="cuisine-btn-plus-5"
                        class="min-h-[72px] px-6 rounded-2xl border-2 border-primary text-primary bg-surface-container-lowest font-bold text-[26px] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
                      >
                        +5 min
                      </button>
                      <button
                        type="button"
                        [disabled]="restaurant.busyAction()"
                        (click)="markReady(order.id)"
                        data-testid="cuisine-btn-mark-ready"
                        class="min-h-[72px] px-8 rounded-2xl bg-emerald-600 text-white font-bold text-[26px] inline-flex items-center gap-2 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-600/50"
                      >
                        <span class="material-symbols-outlined text-[30px]" aria-hidden="true">
                          check_circle
                        </span>
                        Marquer prête
                      </button>
                    </div>
                  </div>
                } @else if (isReadyOrder(order)) {
                  <div
                    class="rounded-2xl bg-emerald-50 border-2 border-emerald-500 p-4 flex flex-wrap items-center justify-between gap-4"
                    data-testid="cuisine-ready-banner"
                  >
                    <div class="flex items-center gap-3 text-emerald-950">
                      <span class="material-symbols-outlined text-[36px] text-emerald-700" aria-hidden="true">
                        check_circle
                      </span>
                      <div>
                        <p class="text-2xl font-bold">Prête, en attente de service</p>
                        <p class="text-lg font-semibold text-emerald-800">
                          prête depuis {{ readyElapsedMinutes(order) }} min · {{ readyDeliveryText(order) }}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      (click)="goToNextOrder(order.id)"
                      data-testid="cuisine-btn-next-order"
                      class="min-h-[72px] px-7 rounded-2xl bg-primary text-on-primary font-bold text-[26px] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
                    >
                      Commande suivante
                    </button>
                  </div>
                }
              </div>
            }
          }
        </section>
      </div>
      }

      <app-modal-shell
        [isOpen]="isEndDayModalOpen()"
        title="Terminer ma journée"
        subtitle="Fin de service cuisine"
        icon="logout"
        testId="end-day-modal"
        (closed)="closeEndMyDayModal()"
      >
        <div modal-body class="space-y-4">
          @if (endDayActiveCount() > 0) {
            <div
              data-testid="end-day-active-warning"
              class="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-base font-semibold flex items-start gap-3"
            >
              <span class="material-symbols-outlined text-[24px] text-amber-700 shrink-0" aria-hidden="true">warning</span>
              <span>
                Vous avez {{ endDayActiveCount() }}
                {{ endDayActiveCount() > 1 ? 'commandes' : 'commande' }} en cours.
                Elles seront proposées aux autres personnes de service.
              </span>
            </div>
          } @else {
            <p class="text-base text-on-surface font-medium" data-testid="end-day-confirm-text">
              Confirmez-vous la fin de votre journée de service ? Vous ne recevrez plus de nouvelles commandes jusqu’au prochain service.
            </p>
          }
          @if (endDayError()) {
            <div class="p-3 rounded-xl bg-error/10 text-error text-sm font-semibold">
              {{ endDayError() }}
            </div>
          }
        </div>
        <div modal-footer class="flex flex-wrap items-center justify-end gap-3 w-full">
          <button
            type="button"
            (click)="closeEndMyDayModal()"
            data-testid="btn-cancel-end-day"
            class="min-h-[48px] px-5 rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface font-bold text-sm cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            [disabled]="endingDay()"
            (click)="confirmEndMyDay()"
            data-testid="btn-confirm-end-day"
            class="min-h-[48px] px-5 rounded-xl bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary font-bold text-sm cursor-pointer"
          >
            {{ endingDay() ? 'Validation...' : 'Confirmer' }}
          </button>
        </div>
      </app-modal-shell>
    </div>
  `,
})
export class CuisineEcranPageComponent implements OnInit, OnDestroy {
  readonly restaurant = inject(RestaurantV3Service);
  private readonly auth = inject(AuthService);
  private readonly dailyStaff = inject(DailyStaffService, { optional: true });
  private readonly seminarService = inject(SeminarService, { optional: true });
  private readonly themeService = inject(ThemeService, { optional: true });
  private readonly layoutState = inject(LayoutStateService, { optional: true });

  readonly isDarkMode = computed(() => Boolean(this.themeService?.isDark()));

  readonly checkingDayStatus = signal<boolean>(true);
  readonly isEndDayModalOpen = signal<boolean>(false);
  readonly endingDay = signal<boolean>(false);
  readonly endDayError = signal<string | null>(null);
  readonly seminarToday = signal<SeminarKitchenTodayDto | null>(null);

  readonly filters: ReadonlyArray<{ id: CuisineFilter; label: string }> = [
    { id: 'ALL', label: 'Tout' },
    { id: 'ROOM', label: 'Chambres' },
    { id: 'TABLE', label: 'Sur place' },
    { id: 'TAKEAWAY', label: 'À emporter' },
  ];
  readonly presetDurations = PRESET_DURATIONS;
  readonly unavailableReasons = UNAVAILABLE_REASONS;
  readonly keypadDigits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const;

  readonly isKitchenOnly = computed(() => isKitchenOnlyRole(this.auth.currentRole()));
  readonly currentUserId = computed(() => this.auth.currentUser()?.id ?? null);
  readonly isOffDuty = computed(() => {
    const st = this.dailyStaff?.myStatus();
    return Boolean(st && st.trade && !st.inService);
  });
  readonly offDutyMessage = computed(
    () => this.dailyStaff?.myStatus()?.message || NOT_PLANNED_TODAY_MESSAGE,
  );
  readonly canShowEndMyDay = computed(() => {
    const st = this.dailyStaff?.myStatus();
    return Boolean(st && st.trade && st.inService);
  });
  readonly canDeclareUnavailable = computed(() => {
    const st = this.dailyStaff?.myStatus();
    return Boolean(st && st.trade && !st.inService && st.hasCancelableShiftToday);
  });
  readonly endDayActiveCount = computed(() => {
    const serverCount = this.dailyStaff?.myStatus()?.activeTaskCount;
    if (typeof serverCount === 'number') return serverCount;
    const uid = this.currentUserId();
    return this.restaurant.kitchenOrders().filter(
      (o) =>
        o.status === 'IN_PREPARATION' &&
        (o.priseEnChargeById === uid || o.targetUserId === uid),
    ).length;
  });
  readonly activeFilter = signal<CuisineFilter>('ALL');
  readonly selectedOrderId = signal<string | null>(null);
  readonly acceptStep = signal<AcceptSubStep>('ASK');
  readonly keypadValue = signal<string>('');
  readonly missingLineIds = signal<string[]>([]);
  readonly missingReasonPreset = signal<string>('Plus de stock');
  missingReasonCustom = '';
  readonly newOrderBanner = signal<NewOrderBanner | null>(null);
  readonly nowTick = signal<number>(Date.now());

  private readonly knownOrderIds = new Set<string>();
  private initializedKnownOrders = false;
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private pollFallbackTimer: ReturnType<typeof setInterval> | null = null;

  readonly currentClock = computed(() => {
    const d = new Date(this.nowTick());
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  });

  readonly activeOrdersCount = computed(() => this.restaurant.kitchenOrders().length);

  readonly filteredOrders = computed(() => {
    const filter = this.activeFilter();
    const list = [...this.restaurant.kitchenOrders()].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    if (filter === 'ALL') return list;
    return list.filter((o) => o.destinationType === filter);
  });

  readonly activeOrder = computed<RestaurantOrderV3 | null>(() => {
    const list = this.filteredOrders();
    if (list.length === 0) return null;
    const selectedId = this.selectedOrderId();
    if (selectedId) {
      const match = list.find((o) => o.id === selectedId);
      if (match) return match;
    }
    return (
      list.find((o) => this.isAcceptableOrder(o)) ??
      list.find((o) => this.isInPreparationOrder(o)) ??
      list[0]
    );
  });

  readonly nextOrders = computed(() => {
    const activeId = this.activeOrder()?.id ?? null;
    return this.filteredOrders().filter((o) => o.id !== activeId);
  });

  readonly visibleQueueOrders = computed(() => this.nextOrders().slice(0, 3));
  readonly overflowQueueCount = computed(() => Math.max(0, this.nextOrders().length - 3));

  readonly keypadMinutes = computed(() => {
    const n = Number(this.keypadValue());
    return Number.isFinite(n) && n >= 1 && n <= 180 ? n : 0;
  });

  constructor() {
    effect(
      () => {
        if (this.isOffDuty()) {
          this.stopRealtimeKitchen();
          return;
        }
        const orders = this.restaurant.kitchenOrders();
        if (!this.initializedKnownOrders) {
          if (orders.length > 0) {
            orders.forEach((o) => this.knownOrderIds.add(o.id));
            this.initializedKnownOrders = true;
          }
          return;
        }
        for (const o of orders) {
          if (!this.knownOrderIds.has(o.id)) {
            this.knownOrderIds.add(o.id);
            this.newOrderBanner.set({
              orderId: o.id,
              label: this.destinationLabel(o),
            });
          }
        }
      },
      { allowSignalWrites: true },
    );
  }

  async ngOnInit(): Promise<void> {
    try {
      const status = await this.dailyStaff?.getMyStatus().catch(() => null);
      if (status && status.trade && !status.inService) {
        this.stopRealtimeKitchen();
        return;
      }
    } finally {
      this.checkingDayStatus.set(false);
    }

    await this.restaurant.loadKitchenOrders();
    if (this.isOffDuty()) {
      this.stopRealtimeKitchen();
      return;
    }

    this.restaurant.kitchenOrders().forEach((o) => this.knownOrderIds.add(o.id));
    this.initializedKnownOrders = true;

    this.restaurant.connectKitchenStream((evt) => {
      if (evt?.order && !this.knownOrderIds.has(evt.order.id)) {
        this.knownOrderIds.add(evt.order.id);
        this.newOrderBanner.set({
          orderId: evt.order.id,
          label: this.destinationLabel(evt.order),
        });
      }
    });

    this.clockTimer = setInterval(() => this.nowTick.set(Date.now()), 5_000);
    // Secours par actualisation toutes les 10 s (si SSE coupé ou en attente)
    this.pollFallbackTimer = setInterval(() => {
      if (this.isOffDuty()) return;
      if (!this.restaurant.sseConnected()) {
        void this.restaurant.loadKitchenOrders();
      }
    }, 10_000);

    void this.loadKitchenSeminarInfo();
  }

  private stopRealtimeKitchen(): void {
    this.restaurant.disconnectKitchenStream();
    this.restaurant.kitchenOrders.set([]);
    this.seminarToday.set(null);
    this.newOrderBanner.set(null);
    this.isEndDayModalOpen.set(false);
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    if (this.pollFallbackTimer) {
      clearInterval(this.pollFallbackTimer);
      this.pollFallbackTimer = null;
    }
  }

  async openEndMyDayModal(): Promise<void> {
    this.endDayError.set(null);
    this.isEndDayModalOpen.set(true);
    try {
      await this.dailyStaff?.getMyStatus();
    } catch {
      // Conservation du compteur déjà connu
    }
  }

  closeEndMyDayModal(): void {
    if (this.endingDay()) return;
    this.isEndDayModalOpen.set(false);
    this.endDayError.set(null);
  }

  async confirmEndMyDay(): Promise<void> {
    if (!this.dailyStaff || this.endingDay()) return;
    this.endingDay.set(true);
    this.endDayError.set(null);
    try {
      await this.dailyStaff.endMyDay();
      this.stopRealtimeKitchen();
    } catch (err) {
      this.endDayError.set(
        err instanceof Error ? err.message : 'Impossible de terminer la journée.',
      );
    } finally {
      this.endingDay.set(false);
    }
  }

  async declareUnavailableToday(): Promise<void> {
    if (!this.dailyStaff) return;
    try {
      await this.dailyStaff.declareUnavailable();
      this.stopRealtimeKitchen();
    } catch {
      // Erreur exposée par DailyStaffService
    }
  }

  async logout(): Promise<void> {
    this.stopRealtimeKitchen();
    this.dailyStaff?.resetMyStatus();
    await this.auth.logout();
  }

  toggleTheme(): void {
    this.themeService?.toggleTheme(this.auth.currentUser()?.id);
  }

  toggleMobileMenu(): void {
    this.layoutState?.toggleMobileMenu();
  }

  private async loadKitchenSeminarInfo(): Promise<void> {
    if (!this.seminarService) return;
    const info = await this.seminarService.fetchKitchenToday();
    this.seminarToday.set(info);
  }

  ngOnDestroy(): void {
    this.restaurant.disconnectKitchenStream();
    if (this.clockTimer) clearInterval(this.clockTimer);
    if (this.pollFallbackTimer) clearInterval(this.pollFallbackTimer);
  }

  setFilter(filter: CuisineFilter): void {
    this.activeFilter.set(filter);
    this.acceptStep.set('ASK');
  }

  selectOrder(orderId: string): void {
    this.selectedOrderId.set(orderId);
    this.acceptStep.set('ASK');
    this.keypadValue.set('');
    this.missingLineIds.set([]);
  }

  openBannerOrder(orderId: string): void {
    this.activeFilter.set('ALL');
    this.selectOrder(orderId);
    this.newOrderBanner.set(null);
  }

  dismissBanner(): void {
    this.newOrderBanner.set(null);
  }

  isAcceptableOrder(order: RestaurantOrderV3): boolean {
    return (
      order.status === 'PENDING' ||
      order.status === 'SENT_TO_KITCHEN' ||
      order.status === 'CONFIRMED'
    );
  }

  isInPreparationOrder(order: RestaurantOrderV3): boolean {
    return order.status === 'IN_PREPARATION';
  }

  isReadyOrder(order: RestaurantOrderV3): boolean {
    return order.status === 'READY' || order.status === 'AUTHORIZED';
  }

  statusFullLabel(order: RestaurantOrderV3): string {
    if (this.isReadyOrder(order)) return 'Prête';
    if (this.isInPreparationOrder(order)) return 'En préparation';
    return 'À accepter';
  }

  destinationIcon(order: RestaurantOrderV3): string {
    if (order.destinationType === 'ROOM') return 'bed';
    if (order.destinationType === 'TABLE') return 'restaurant';
    return 'shopping_bag';
  }

  destinationLabel(order: RestaurantOrderV3): string {
    if (order.destinationType === 'ROOM') {
      return order.roomNumber ? `Chambre ${order.roomNumber}` : order.destinationLabel;
    }
    if (order.destinationType === 'TABLE') {
      return order.tableLabel || order.destinationLabel;
    }
    return `À emporter N° ${order.ticketNumber}`;
  }

  waitMinutes(order: RestaurantOrderV3): number {
    return elapsedMinutesSince(order.createdAt, this.nowTick());
  }

  readyElapsedMinutes(order: RestaurantOrderV3): number {
    return elapsedMinutesSince(order.preteAt ?? order.readyAt ?? order.updatedAt, this.nowTick());
  }

  readyDeliveryText(order: RestaurantOrderV3): string {
    if (order.destinationType === 'ROOM') return 'à porter à la chambre';
    if (order.destinationType === 'TABLE') {
      const table = order.tableLabel || order.destinationLabel;
      return `à servir à la ${table}`;
    }
    return `à remettre au client (N° ${order.ticketNumber})`;
  }

  summarizeDishes(order: RestaurantOrderV3): string {
    return order.items.map((l) => `${l.quantity}× ${l.name}`).join(', ');
  }

  dishFontSizePx(lineCount: number): number {
    if (lineCount <= 6) return 34;
    if (lineCount <= 8) return 28;
    return 24;
  }

  timelineStepClass(order: RestaurantOrderV3, step: 1 | 2 | 3): string {
    const current = this.isReadyOrder(order) ? 3 : this.isInPreparationOrder(order) ? 2 : 1;
    const base =
      'min-h-[44px] max-md:min-h-[36px] px-3 max-md:px-1.5 py-2 max-md:py-1 rounded-xl text-center text-lg max-md:text-xs font-bold flex items-center justify-center whitespace-nowrap ';
    if (step === current) {
      if (step === 3) return base + 'bg-emerald-600 text-white';
      return base + 'bg-primary text-on-primary';
    }
    if (step < current) {
      return base + 'bg-emerald-100 text-emerald-900 border border-emerald-400';
    }
    return base + 'bg-surface-container text-on-surface-variant';
  }

  queueCardClasses(order: RestaurantOrderV3): string {
    const base =
      'min-h-[64px] w-full rounded-xl p-3.5 border-2 flex flex-col gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50 ';
    if (this.isReadyOrder(order)) {
      return base + 'bg-emerald-50 border-emerald-500 text-emerald-950 hover:bg-emerald-100/80';
    }
    return (
      base +
      'bg-surface-container-lowest border-outline-variant/60 text-on-surface hover:border-primary'
    );
  }

  openMissingPanel(): void {
    this.missingLineIds.set([]);
    this.missingReasonPreset.set('Plus de stock');
    this.missingReasonCustom = '';
    this.acceptStep.set('MISSING');
  }

  cancelAcceptSubStep(): void {
    this.acceptStep.set('ASK');
  }

  toggleMissingLine(lineId: string): void {
    const cur = this.missingLineIds();
    this.missingLineIds.set(
      cur.includes(lineId) ? cur.filter((id) => id !== lineId) : [...cur, lineId],
    );
  }

  selectMissingReason(reason: string): void {
    this.missingReasonPreset.set(reason);
  }

  openKeypad(): void {
    this.keypadValue.set('');
    this.acceptStep.set('KEYPAD');
  }

  appendKeypadDigit(digit: string): void {
    const next = (this.keypadValue() + digit).slice(0, 3);
    this.keypadValue.set(next);
  }

  clearKeypad(): void {
    this.keypadValue.set('');
  }

  async startPreparation(orderId: string, minutes: number): Promise<void> {
    if (minutes < 1) return;
    this.selectedOrderId.set(orderId);
    const ok = await this.restaurant.updateOrderStatus(orderId, 'IN_PREPARATION', {
      prepTimeMinutes: minutes,
    });
    if (ok) {
      this.acceptStep.set('ASK');
      this.keypadValue.set('');
    }
  }

  async submitMissingDishes(order: RestaurantOrderV3): Promise<void> {
    const lineIds = this.missingLineIds();
    if (lineIds.length === 0) return;
    const reason =
      this.missingReasonPreset() === 'Autre'
        ? this.missingReasonCustom.trim() || 'Autre'
        : this.missingReasonPreset();
    const ok = await this.restaurant.updateOrderStatus(order.id, undefined, {
      unavailableLineIds: lineIds,
      unavailableReason: reason,
    });
    if (ok) {
      this.acceptStep.set('ASK');
      this.missingLineIds.set([]);
    }
  }

  async addFiveMinutes(orderId: string): Promise<void> {
    await this.restaurant.updateOrderStatus(orderId, undefined, { addMinutes: 5 });
  }

  async markReady(orderId: string): Promise<void> {
    this.selectedOrderId.set(orderId);
    await this.restaurant.updateOrderStatus(orderId, 'READY');
  }

  goToNextOrder(currentOrderId: string): void {
    const next = this.filteredOrders().find((o) => o.id !== currentOrderId);
    this.selectedOrderId.set(next ? next.id : null);
    this.acceptStep.set('ASK');
  }

  orderCountdown(order: RestaurantOrderV3) {
    return computePrepCountdown(order.heureFinPrevue, this.nowTick());
  }

  formatReadyTime(iso: string | null | undefined): string {
    return iso ? formatOrderTime(iso) : '--:--';
  }

  countdownDashOffset(order: RestaurantOrderV3): number {
    const total = Math.max(1, order.tempsPreparationMinutes ?? 15);
    const cd = this.orderCountdown(order);
    if (cd.isOverdue) return 0;
    const ratio = Math.max(0, Math.min(1, cd.minutesRemaining / total));
    return 213.6 * (1 - ratio);
  }
}
