import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ReservationModalService } from '../../../../core/services/reservation-modal.service';
import { RoomsService } from '../../../../core/services/rooms.service';
import { PlanningService } from '../../../../core/services/planning.service';
import { FacturationService } from '../../../../facturation-v3/services/facturation.service';
import { AuthService } from '../../../../core/services/auth.service';
import { SeminarService } from '../../../../core/services/seminar.service';
import { SeminarAccueilTodayDto } from '@residence-blue/shared';
import { AccueilStatsDuJourComponent } from '../../components/accueil-stats-du-jour/accueil-stats-du-jour.component';
import { EquipeDuJourCardComponent } from '../../components/equipe-du-jour-card/equipe-du-jour-card.component';
import { DemandesEnAttenteCardComponent } from '../../components/demandes-en-attente-card/demandes-en-attente-card.component';

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    AccueilStatsDuJourComponent,
    EquipeDuJourCardComponent,
    DemandesEnAttenteCardComponent,
  ],
  host: { class: 'block w-full' },
  template: `
    <div class="w-full font-['Manrope'] pb-16 space-y-6">
      <!-- 1. Bannière pleine largeur : Salle de réception Résidence Blue avec titre centré soigné -->
      <figure
        class="relative w-full md:-mx-margin md:w-[calc(100%+4rem)] overflow-hidden bg-[#0A2540] shadow-md m-0"
        data-testid="dashboard-reception-banner"
      >
        <picture class="block w-full">
          <source
            type="image/webp"
            srcset="
              assets/images/salle-reception-residence-blue-640w.webp 640w,
              assets/images/salle-reception-residence-blue-1024w.webp 1024w,
              assets/images/salle-reception-residence-blue.webp 1360w
            "
            sizes="100vw"
          />
          <img
            src="assets/images/salle-reception-residence-blue.jpg"
            alt="Salle de réception élégante bleu royal — Résidence Blue, Grand Standing, Thiès"
            loading="eager"
            decoding="async"
            data-testid="dashboard-reception-image"
            class="block w-full h-56 sm:h-72 md:h-80 lg:h-96 object-cover object-center scale-[1.01]"
          />
        </picture>

        <!-- Voile dégradé subtil pour sublimer la lisibilité du titre au centre -->
        <div
          class="absolute inset-0 bg-gradient-to-b from-[#0A2540]/45 via-[#0A2540]/55 to-[#0A2540]/70"
          aria-hidden="true"
        ></div>

        <!-- Titre centré au milieu de l’image avec police éditoriale Newsreader -->
        <figcaption
          class="absolute inset-0 flex flex-col items-center justify-center text-center px-4 sm:px-8 select-none"
        >
          <div class="inline-flex items-center gap-2.5 sm:gap-3 mb-2 sm:mb-3">
            <span class="h-[1px] w-6 sm:w-12 bg-amber-300/85" aria-hidden="true"></span>
            <span class="text-[10px] sm:text-xs font-semibold uppercase tracking-[0.28em] text-amber-200 drop-shadow">
              Grand Standing &bull; Thiès
            </span>
            <span class="h-[1px] w-6 sm:w-12 bg-amber-300/85" aria-hidden="true"></span>
          </div>
          <h2
            data-testid="dashboard-hero-welcome-title"
            style="font-family: 'Newsreader', Georgia, serif;"
            class="text-2xl sm:text-4xl md:text-5xl lg:text-[54px] font-medium text-white tracking-tight leading-[1.15] max-w-4xl drop-shadow-[0_4px_18px_rgba(0,0,0,0.75)]"
          >
            Bienvenue à l’Hôtel Résidence Blue
          </h2>
          <div
            class="mt-3 sm:mt-4 h-1 w-16 sm:w-24 rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-amber-300 shadow-sm"
            aria-hidden="true"
          ></div>
        </figcaption>
      </figure>

      <div class="px-4 sm:px-6 md:px-2 max-w-7xl mx-auto space-y-6">
        <!-- Feedback Toast Notification -->
        <div
          *ngIf="toastMessage()"
          class="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center gap-2 animate-fadeIn"
          data-testid="dashboard-toast"
        >
          <span class="material-symbols-outlined text-base text-emerald-600">check_circle</span>
          <span>{{ toastMessage() }}</span>
        </div>
      <!-- 2. Titre Clair sans Jargon -->
      <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 border-b border-stone-200 pb-4">
        <div>
          <h1 class="text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight">
            Accueil &amp; Activité du jour
          </h1>
          <p class="text-xs text-stone-500 mt-1">
            Résidence Blue &bull; Grand Standing, Thiès &bull; {{ roomsCount() }} Chambres
          </p>
        </div>
        <div class="text-xs text-stone-500 font-mono">
          {{ todayDateFormatted() }}
        </div>
      </div>

      @if (seminarAccueilToday()?.hasSeminar && seminarAccueilToday()?.summaryLine; as semLine) {
        <a
          routerLink="/planning"
          [queryParams]="{ tab: 'seminaire' }"
          data-testid="accueil-seminar-today-line"
          class="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-950 text-sm font-bold hover:bg-teal-100/80 transition-colors no-underline"
        >
          <span class="material-symbols-outlined text-[18px] text-teal-700" aria-hidden="true">meeting_room</span>
          <span>{{ semLine }}</span>
        </a>
      }

      @if (isDirector()) {
        <app-demandes-en-attente-card />
      }

      <!-- 3. Les 4 Chiffres Clés (Kpi Cards) -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4" data-testid="kpis-section">
        <!-- Chiffre 1 : Occupation -->
        <div class="bg-white p-5 rounded-2xl border border-stone-200 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-stone-500 mb-2">
            <span class="text-xs font-bold uppercase tracking-wider">Taux d'occupation</span>
            <span class="material-symbols-outlined text-xl text-[#135bec]">hotel</span>
          </div>
          <div>
            <div class="text-3xl font-black text-stone-900 tracking-tight font-mono">
              {{ occupancyRatePercent() }} %
            </div>
            <div class="text-xs text-stone-500 mt-1">
              <strong class="text-emerald-700 font-bold">{{ occupiedRoomsCount() }} chambres occupées</strong> sur {{ roomsCount() }}
            </div>
          </div>
        </div>

        <!-- Chiffre 2 : Arrivées prévues -->
        <div class="bg-white p-5 rounded-2xl border border-stone-200 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-stone-500 mb-2">
            <span class="text-xs font-bold uppercase tracking-wider">Arrivées prévues</span>
            <span class="material-symbols-outlined text-xl text-emerald-600">login</span>
          </div>
          <div>
            <div class="text-3xl font-black text-stone-900 tracking-tight font-mono">
              {{ arrivalsTodayCount() }}
            </div>
            <div class="text-xs text-stone-500 mt-1">
              Clients attendus cet après-midi
            </div>
          </div>
        </div>

        <!-- Chiffre 3 : Départs prévus -->
        <div class="bg-white p-5 rounded-2xl border border-stone-200 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-stone-500 mb-2">
            <span class="text-xs font-bold uppercase tracking-wider">Départs prévus</span>
            <span class="material-symbols-outlined text-xl text-amber-600">logout</span>
          </div>
          <div>
            <div class="text-3xl font-black text-stone-900 tracking-tight font-mono">
              {{ departuresTodayCount() }}
            </div>
            <div class="text-xs text-stone-500 mt-1">
              Dont {{ freedTodayCount() }} chambre déjà libérée
            </div>
          </div>
        </div>

        @if (canViewAmounts()) {
        <!-- Chiffre 4 : Recette encaissée du jour -->
        <div class="bg-white p-5 rounded-2xl border border-stone-200 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-stone-500 mb-2">
            <span class="text-xs font-bold uppercase tracking-wider">Recette du jour</span>
            <span class="material-symbols-outlined text-xl text-emerald-600">payments</span>
          </div>
          <div>
            <div class="text-2xl sm:text-3xl font-black text-[#135bec] tracking-tight font-mono">
              {{ formattedTodayRevenue() }} <span class="text-xs font-semibold text-stone-500">FCFA</span>
            </div>
            <div class="text-xs text-stone-500 mt-1">
              Chambres, restaurant &amp; piscine
            </div>
          </div>
        </div>
        }
      </div>

      @if (canAccessPlanning() || canAccessRestaurant() || canAccessFacturation()) {
      <!-- 4. Les 5 Boutons d'Action Principaux (>= 44px) -->
      <div class="bg-white p-6 rounded-2xl border border-stone-200 shadow-sm space-y-4">
        <div>
          <h2 class="text-base font-bold text-stone-900">
            Actions rapides d'exploitation
          </h2>
          <p class="text-xs text-stone-500">
            Effectuez les opérations courantes de l'hôtel en un clic
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3" data-testid="action-buttons-group">
          @if (canAccessPlanning()) {
          <!-- Action 1 : Nouvelle réservation -->
          <button
            type="button"
            (click)="openNewReservation()"
            data-testid="btn-action-reservation"
            class="h-14 min-h-[44px] px-4 rounded-xl bg-[#135bec] hover:bg-blue-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer active:scale-[0.98]"
          >
            <span class="material-symbols-outlined text-xl">add_circle</span>
            <span>Nouvelle réservation</span>
          </button>

          <!-- Action 2 : Arrivée (Check-in) -->
          <button
            type="button"
            (click)="openArrivalModal()"
            data-testid="btn-action-arrival"
            class="h-14 min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer active:scale-[0.98]"
          >
            <span class="material-symbols-outlined text-xl">key</span>
            <span>Arrivée (Check-in)</span>
          </button>

          <!-- Action 3 : Départ (Check-out) -->
          <button
            type="button"
            (click)="openDepartureModal()"
            data-testid="btn-action-departure"
            class="h-14 min-h-[44px] px-4 rounded-xl bg-stone-800 hover:bg-stone-900 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer active:scale-[0.98]"
          >
            <span class="material-symbols-outlined text-xl">meeting_room</span>
            <span>Départ (Check-out)</span>
          </button>
          }

          @if (canAccessRestaurant()) {
          <!-- Action 4 : Commande en chambre -->
          <a
            routerLink="/restaurant"
            data-testid="btn-action-room-service"
            class="h-14 min-h-[44px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer active:scale-[0.98] text-center no-underline"
          >
            <span class="material-symbols-outlined text-xl">room_service</span>
            <span>Commande en chambre</span>
          </a>
          }

          @if (canAccessFacturation()) {
          <!-- Action 5 : Encaisser -->
          <a
            routerLink="/facturation"
            data-testid="btn-action-encaissement"
            class="h-14 min-h-[44px] px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-900 border border-stone-300 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] text-center no-underline"
          >
            <span class="material-symbols-outlined text-xl text-emerald-600">point_of_sale</span>
            <span>Encaisser</span>
          </a>
          }
        </div>
      </div>
      }

      <!-- 4b. Statistiques du jour (composant dédié) -->
      <app-accueil-stats-du-jour />

      @if (canSeeEquipeDuJour()) {
        <!-- 4c. Équipe du jour : réception et direction uniquement -->
        <app-equipe-du-jour-card />
      }

      <!-- 5. Modale Arrivée / Départ reliée aux vrais séjours du jour (BUG-003) -->
      <div
        *ngIf="activeModal()"
        class="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
        data-testid="dashboard-action-modal"
      >
        <div class="bg-white rounded-2xl max-w-lg w-full max-h-[85dvh] flex flex-col shadow-2xl border border-stone-200 animate-scaleUp overflow-hidden">
          <div class="flex items-center justify-between gap-3 px-6 py-4 border-b border-stone-200 shrink-0">
            <div class="flex items-center gap-3">
              <span class="material-symbols-outlined text-2xl text-[#135bec]">{{ activeModal()!.icon }}</span>
              <h3 class="text-base font-bold text-stone-900" data-testid="modal-title">
                {{ activeModal()!.title }}
              </h3>
            </div>
            <button
              type="button"
              (click)="activeModal.set(null)"
              class="h-9 w-9 rounded-lg text-stone-500 hover:bg-stone-100 flex items-center justify-center cursor-pointer"
              aria-label="Fermer"
              data-testid="btn-modal-close"
            >
              ✕
            </button>
          </div>

          <div class="p-6 overflow-y-auto space-y-4">
            <p class="text-sm text-stone-600" data-testid="modal-message">
              {{ activeModal()!.message }}
            </p>

            @if (activeModal()!.error) {
              <div class="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-medium" role="alert" data-testid="modal-error">
                {{ activeModal()!.error }}
              </div>
            }

            @if (activeModal()!.items.length > 0) {
              <div class="space-y-2.5" data-testid="dashboard-stay-list">
                @for (item of activeModal()!.items; track item.id) {
                  <div class="p-3.5 rounded-xl border border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-3">
                    <div class="min-w-0">
                      <p class="text-sm font-bold text-stone-900 truncate">{{ item.guestName }}</p>
                      <p class="text-xs text-stone-600">
                        Chambre {{ item.roomNumber }} · {{ item.checkInDate }} → {{ item.checkOutDate }}
                        @if (canViewAmounts() && item.remainingFcfa > 0) {
                          <span class="ml-1 font-semibold text-amber-800">
                            · Solde : {{ item.remainingFcfa.toLocaleString('fr-FR') }} FCFA
                          </span>
                        }
                      </p>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      @if (activeModal()!.mode === 'departure' && canAccessFacturation()) {
                        <button
                          type="button"
                          (click)="goToFacturation()"
                          class="h-10 px-3 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold cursor-pointer"
                        >
                          Facturation
                        </button>
                      }
                      <button
                        type="button"
                        [disabled]="modalBusy()"
                        (click)="executeStayAction(activeModal()!.mode, item.id, item.guestName, item.roomNumber)"
                        class="h-10 px-4 rounded-lg bg-[#135bec] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                        [attr.data-testid]="'btn-stay-action-' + item.id"
                      >
                        {{ activeModal()!.mode === 'arrival' ? 'Enregistrer check-in' : 'Valider check-out' }}
                      </button>
                    </div>
                  </div>
                }
              </div>
            }
          </div>

          <div class="flex items-center justify-end gap-2 px-6 py-4 border-t border-stone-200 bg-stone-50 shrink-0">
            <button
              type="button"
              (click)="activeModal.set(null)"
              class="h-11 min-h-[44px] px-4 rounded-xl text-stone-600 hover:text-stone-900 text-xs font-semibold cursor-pointer"
              data-testid="btn-modal-cancel"
            >
              Fermer
            </button>
            <button
              type="button"
              (click)="goToPlanning()"
              class="h-11 min-h-[44px] px-5 rounded-xl bg-[#135bec] hover:bg-blue-700 text-white font-bold text-xs shadow-sm cursor-pointer"
              data-testid="btn-modal-confirm"
            >
              {{ activeModal()!.confirmText }}
            </button>
          </div>
        </div>
      </div>

      </div>
    </div>
  `
})
export class DashboardPageComponent {
  readonly roomsService = inject(RoomsService, { optional: true });
  readonly planningService = inject(PlanningService, { optional: true });
  readonly facturationService = inject(FacturationService, { optional: true });
  private readonly authService = inject(AuthService, { optional: true });
  private readonly seminarService = inject(SeminarService, { optional: true });

  readonly seminarAccueilToday = signal<SeminarAccueilTodayDto | null>(null);

  constructor() {
    effect(() => {
      if (this.authService?.isAuthenticated()) {
        if (this.canAccessFacturation()) {
          void this.facturationService?.loadCounter();
        }
        if (this.canAccessPlanning()) {
          void this.planningService?.fetchFromServer();
        }
        if (this.authService?.hasScreen('accueil', 'LECTURE')) {
          void this.seminarService?.fetchAccueilToday().then((info) => {
            this.seminarAccueilToday.set(info);
          });
        }
      }
    });
  }

  readonly roomsCount = computed(() => (this.roomsService ? this.roomsService.rooms().length : 0));
  readonly occupiedRoomsCount = computed(() =>
    this.roomsService ? this.roomsService.activeRooms().filter((r) => r.status === 'OCCUPIED').length : 0
  );
  readonly occupancyRatePercent = computed(() => {
    const total = this.roomsCount();
    return total > 0 ? Math.round((this.occupiedRoomsCount() / total) * 100) : 0;
  });
  readonly arrivalsTodayCount = computed(() =>
    this.planningService ? this.planningService.dailyMetrics().arrivalsToday : 0
  );
  readonly departuresTodayCount = computed(() =>
    this.planningService ? this.planningService.dailyMetrics().departuresToday : 0
  );
  readonly freedTodayCount = computed(() =>
    this.planningService
      ? this.planningService.allReservations().filter((r) => r.status === 'CHECKOUT').length
      : 0
  );
  readonly todayRevenueFcfa = computed(() => {
    return this.facturationService?.counter()?.kpis?.collectedTodayFcfa ?? 0;
  });
  readonly formattedTodayRevenue = computed(() => this.todayRevenueFcfa().toLocaleString('fr-FR'));
  readonly isDirector = computed(() => this.authService?.isDirector() ?? false);
  readonly canViewAmounts = computed(() => this.authService?.hasPermission('voir_montants') ?? false);
  readonly canAccessPlanning = computed(() => this.authService?.hasScreen('planning', 'ECRITURE') ?? false);
  readonly canAccessRestaurant = computed(() => this.authService?.hasScreen('restaurant', 'LECTURE') ?? false);
  readonly canAccessFacturation = computed(() => this.authService?.hasScreen('facturation', 'LECTURE') ?? false);
  readonly canSeeEquipeDuJour = computed(() => {
    const role = String(this.authService?.currentRole() ?? '').toUpperCase();
    return role === 'DIRECTION' || role === 'RECEPTION';
  });
  private readonly router = inject(Router);
  private readonly reservationModal = inject(ReservationModalService);

  readonly toastMessage = signal<string | null>(null);
  readonly modalBusy = signal<boolean>(false);

  readonly activeModal = signal<{
    mode: 'arrival' | 'departure';
    title: string;
    message: string;
    icon: string;
    confirmText: string;
    error?: string | null;
    items: Array<{
      id: string;
      guestName: string;
      roomNumber: string;
      checkInDate: string;
      checkOutDate: string;
      remainingFcfa: number;
    }>;
  } | null>(null);

  todayDateFormatted = computed(() => {
    return new Date().toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  });

  // Action 1 : Nouvelle réservation
  openNewReservation(): void {
    this.reservationModal.open();
  }

  // Action 2 : Arrivée (Check-in) — reliée aux vrais séjours attendus (BUG-003)
  openArrivalModal(): void {
    void this.planningService?.fetchFromServer();
    const today = this.planningService?.todayIso() || new Date().toISOString().slice(0, 10);
    const all = this.planningService?.allReservations() ?? [];
    const expected = all.filter(
      (r) =>
        (r.status === 'CONFIRME' || r.status === 'ARRIVEE_AUJ') &&
        r.checkInDate <= today &&
        r.checkOutDate >= today,
    );
    const fallbackUpcoming =
      expected.length > 0
        ? expected
        : all.filter((r) => r.status === 'CONFIRME' || r.status === 'ARRIVEE_AUJ').slice(0, 5);

    this.activeModal.set({
      mode: 'arrival',
      title: 'Enregistrer une arrivée (Check-in)',
      message:
        fallbackUpcoming.length > 0
          ? 'Sélectionnez une réservation confirmée pour enregistrer le check-in et remettre la clé.'
          : 'Aucune arrivée attendue pour le moment. Consultez le planning pour gérer les réservations.',
      icon: 'key',
      confirmText: 'Ouvrir le Planning',
      error: null,
      items: fallbackUpcoming.map((r) => ({
        id: r.id,
        guestName: r.guestName,
        roomNumber: r.roomNumber,
        checkInDate: r.checkInDate,
        checkOutDate: r.checkOutDate,
        remainingFcfa: r.remainingFcfa ?? 0,
      })),
    });
  }

  // Action 3 : Départ (Check-out) — reliée aux vrais séjours en cours (BUG-003)
  openDepartureModal(): void {
    void this.planningService?.fetchFromServer();
    const all = this.planningService?.allReservations() ?? [];
    const activeStays = all.filter((r) => r.status === 'EN_SEJOUR' || r.status === 'DEPART_AUJ');

    this.activeModal.set({
      mode: 'departure',
      title: 'Enregistrer un départ (Check-out)',
      message:
        activeStays.length > 0
          ? 'Sélectionnez un séjour en cours pour procéder au check-out ou ouvrir la facturation.'
          : 'Aucun séjour en cours à clôturer pour le moment.',
      icon: 'meeting_room',
      confirmText: 'Ouvrir le Planning',
      error: null,
      items: activeStays.map((r) => ({
        id: r.id,
        guestName: r.guestName,
        roomNumber: r.roomNumber,
        checkInDate: r.checkInDate,
        checkOutDate: r.checkOutDate,
        remainingFcfa: r.remainingFcfa ?? 0,
      })),
    });
  }

  async executeStayAction(
    mode: 'arrival' | 'departure',
    reservationId: string,
    guestName: string,
    roomNumber: string,
  ): Promise<void> {
    if (this.modalBusy()) return;
    this.modalBusy.set(true);
    this.activeModal.update((m) => (m ? { ...m, error: null } : null));

    const endpoint =
      mode === 'arrival'
        ? `/api/reservations/${encodeURIComponent(reservationId)}/check-in`
        : `/api/reservations/${encodeURIComponent(reservationId)}/check-out`;

    try {
      const res =
        this.authService && typeof this.authService.authenticatedFetch === 'function'
          ? await this.authService.authenticatedFetch(endpoint, { method: 'POST' })
          : await fetch(endpoint, {
              method: 'POST',
              credentials: 'include',
              headers: this.authService ? this.authService.getAuthHeaders() : {},
            });

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const msg =
          (Array.isArray(body?.message) ? body.message.join(' • ') : body?.message) ||
          (mode === 'arrival'
            ? 'Impossible d’enregistrer le check-in.'
            : 'Impossible de valider le check-out (vérifiez le règlement en Facturation).');
        this.activeModal.update((m) => (m ? { ...m, error: msg } : null));
        return;
      }

      this.activeModal.set(null);
      await Promise.all([
        this.planningService?.fetchFromServer(),
        this.roomsService?.fetchFromServer(),
        this.canAccessFacturation() ? this.facturationService?.loadCounter() : Promise.resolve(),
      ]);
      this.showToast(
        mode === 'arrival'
          ? `Check-in confirmé : ${guestName} installé(e) en chambre ${roomNumber}.`
          : `Check-out confirmé : Chambre ${roomNumber} (${guestName}) libérée et passée en nettoyage.`,
      );
    } catch {
      this.activeModal.update((m) =>
        m ? { ...m, error: 'Connexion serveur indisponible. Ouvrez le Planning pour réessayer.' } : null,
      );
    } finally {
      this.modalBusy.set(false);
    }
  }

  goToPlanning(): void {
    this.activeModal.set(null);
    void this.router.navigate(['/planning']);
  }

  // Action 4 : Commande en chambre
  goToRoomService(): void {
    void this.router.navigate(['/restaurant']);
  }

  // Action 5 : Encaisser
  goToFacturation(): void {
    this.activeModal.set(null);
    void this.router.navigate(['/facturation']);
  }

  showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => {
      this.toastMessage.set(null);
    }, 4000);
  }
}
