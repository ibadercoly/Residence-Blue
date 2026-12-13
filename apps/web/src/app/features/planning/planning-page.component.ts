import { Component, HostListener, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PlanningService } from '../../core/services/planning.service';
import { addDaysToIso } from '../../core/utils/dakar-date.util';
import { ReservationModalService } from '../../core/services/reservation-modal.service';
import { RoomsService } from '../../core/services/rooms.service';
import { NetworkService } from '../../core/offline/network.service';
import {
  ReservationStatusType,
  isInactivePlanningStatus,
} from '../../core/models/planning.model';
import { formatFcfa } from '@residence-blue/shared';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';
import { ActionButtonComponent } from '../../shared/components/action-button/action-button.component';
import { SeminarCalendarComponent } from './components/seminar-calendar.component';

const PLANNING_TAB_STORAGE_KEY = 'rb_planning_active_tab';

@Component({
  selector: 'app-planning-page',
  standalone: true,
  imports: [CommonModule, StatusBadgeComponent, ActionButtonComponent, SeminarCalendarComponent],
  template: `
    <div class="flex flex-col w-full max-w-full overflow-x-hidden pb-16 text-on-surface" data-testid="planning-page">
      <!-- 1. EN-TÊTE : Titre, bascule Chambres / Salle de séminaire, et bouton Nouvelle réservation -->
      <header class="flex flex-col gap-4 mb-5">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 class="font-headline-md text-2xl sm:text-3xl font-bold tracking-tight text-on-surface">
              Planning
            </h1>
            <p class="font-body-sm text-xs sm:text-sm text-outline mt-0.5">
              @if (activePlanningTab() === 'rooms') {
                Occupation des {{ planningService.catalogRooms.length }} chambres • Résidence Blue Thiès
              } @else {
                Calendrier de la salle de séminaire • Résidence Blue Thiès
              }
            </p>
            @if (activePlanningTab() === 'rooms' && roomAlertsCount() > 0 && latestRoomAlert(); as latestAlert) {
              <button
                type="button"
                (click)="acknowledgePlanningAlerts()"
                data-testid="planning-live-alert-badge"
                class="mt-2 inline-flex items-center gap-2 min-h-[44px] px-3 py-2 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold shadow-xs hover:bg-emerald-100 transition-colors cursor-pointer"
              >
                <span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true"></span>
                <span>{{ roomAlertsCount() }} alerte(s) • {{ latestAlert.message }}</span>
              </button>
            }
          </div>
          @if (activePlanningTab() === 'rooms') {
            <button
              type="button"
              (click)="openNewReservation()"
              data-testid="planning-header-new-btn"
              class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-on-primary font-title-sm text-sm font-semibold shadow-sm hover:bg-primary-container hover:text-on-primary-container transition-all cursor-pointer shrink-0"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">add</span>
              <span>Nouvelle réservation</span>
            </button>
          }
        </div>

        <!-- Deux grands boutons côte à côte : Chambres / Salle de séminaire (choix mémorisé) -->
        <div
          class="grid grid-cols-2 gap-2.5 sm:max-w-lg"
          role="tablist"
          aria-label="Choisir le planning"
          data-testid="planning-mode-switcher"
        >
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="activePlanningTab() === 'rooms'"
            data-testid="planning-tab-rooms"
            (click)="selectPlanningTab('rooms')"
            class="min-h-[48px] px-4 py-2.5 rounded-xl border text-base font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            [class.bg-primary]="activePlanningTab() === 'rooms'"
            [class.text-on-primary]="activePlanningTab() === 'rooms'"
            [class.border-primary]="activePlanningTab() === 'rooms'"
            [class.bg-surface-container-lowest]="activePlanningTab() !== 'rooms'"
            [class.text-on-surface]="activePlanningTab() !== 'rooms'"
            [class.border-outline-variant]="activePlanningTab() !== 'rooms'"
          >
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">bed</span>
            <span>Chambres</span>
          </button>

          <button
            type="button"
            role="tab"
            [attr.aria-selected]="activePlanningTab() === 'seminar'"
            data-testid="planning-tab-seminar"
            (click)="selectPlanningTab('seminar')"
            class="min-h-[48px] px-4 py-2.5 rounded-xl border text-base font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            [class.bg-primary]="activePlanningTab() === 'seminar'"
            [class.text-on-primary]="activePlanningTab() === 'seminar'"
            [class.border-primary]="activePlanningTab() === 'seminar'"
            [class.bg-surface-container-lowest]="activePlanningTab() !== 'seminar'"
            [class.text-on-surface]="activePlanningTab() !== 'seminar'"
            [class.border-outline-variant]="activePlanningTab() !== 'seminar'"
          >
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">meeting_room</span>
            <span>Salle de séminaire</span>
          </button>
        </div>
      </header>

      @if (activePlanningTab() === 'seminar') {
        <app-seminar-calendar></app-seminar-calendar>
      } @else {

      <!-- 2. BANDE DE 3 CHIFFRES DU JOUR : Arrivées, Départs, Chambres libres (Rien d'autre) -->
      <section
        class="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-6"
        aria-label="Chiffres clés du jour"
        data-testid="planning-daily-metrics"
      >
        <!-- Arrivées aujourd'hui -->
        <div class="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/20 shadow-xs flex items-center justify-between">
          <div class="flex flex-col">
            <span class="font-label-md text-xs uppercase tracking-wider text-outline font-semibold">
              Arrivées aujourd'hui
            </span>
            <span class="font-headline-md text-2xl sm:text-3xl font-bold text-on-surface mt-1" data-testid="metric-arrivals">
              {{ planningService.dailyMetrics().arrivalsToday }}
            </span>
          </div>
          <div class="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[24px]" aria-hidden="true">login</span>
          </div>
        </div>

        <!-- Départs aujourd'hui -->
        <div class="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/20 shadow-xs flex items-center justify-between">
          <div class="flex flex-col">
            <span class="font-label-md text-xs uppercase tracking-wider text-outline font-semibold">
              Départs aujourd'hui
            </span>
            <span class="font-headline-md text-2xl sm:text-3xl font-bold text-on-surface mt-1" data-testid="metric-departures">
              {{ planningService.dailyMetrics().departuresToday }}
            </span>
          </div>
          <div class="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-700 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[24px]" aria-hidden="true">logout</span>
          </div>
        </div>

        <!-- Chambres libres -->
        <div class="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/20 shadow-xs flex items-center justify-between">
          <div class="flex flex-col">
            <span class="font-label-md text-xs uppercase tracking-wider text-outline font-semibold">
              Chambres libres
            </span>
            <span class="font-headline-md text-2xl sm:text-3xl font-bold text-emerald-700 mt-1" data-testid="metric-free">
              {{ planningService.dailyMetrics().freeRoomsToday }}
            </span>
          </div>
          <div class="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-700 flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-[24px]" aria-hidden="true">hotel</span>
          </div>
        </div>
      </section>

      <!-- 3. BARRE D'OUTILS SUR UNE SEULE LIGNE : Navigation période, recherche, filtre unique -->
      <section
        class="bg-surface-container-lowest border border-outline-variant/20 rounded-xl p-3 shadow-xs mb-6 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 w-full"
        data-testid="planning-toolbar"
      >
        <!-- Navigation de période : ◀ Aujourd'hui ▶ avec intitulé -->
        <div class="flex items-center gap-2 shrink-0">
          <div class="inline-flex items-center bg-surface-container-low rounded-lg p-0.5 border border-outline-variant/15">
            <button
              type="button"
              (click)="planningService.navigatePrevious()"
              title="Semaine précédente"
              aria-label="Semaine précédente"
              data-testid="btn-prev-week"
              class="min-w-[44px] min-h-[44px] w-11 h-11 rounded flex items-center justify-center text-on-surface hover:bg-surface-container hover:text-primary transition-colors cursor-pointer"
            >
              <span class="material-symbols-outlined text-[18px]">chevron_left</span>
            </button>
            <button
              type="button"
              (click)="planningService.navigateToday()"
              data-testid="btn-today"
              class="px-3 min-h-[44px] h-11 rounded text-xs font-semibold bg-primary text-on-primary hover:bg-primary/90 transition-colors cursor-pointer"
            >
              Aujourd'hui
            </button>
            <button
              type="button"
              (click)="planningService.navigateNext()"
              title="Semaine suivante"
              aria-label="Semaine suivante"
              data-testid="btn-next-week"
              class="min-w-[44px] min-h-[44px] w-11 h-11 rounded flex items-center justify-center text-on-surface hover:bg-surface-container hover:text-primary transition-colors cursor-pointer"
            >
              <span class="material-symbols-outlined text-[18px]">chevron_right</span>
            </button>
          </div>
          <span class="font-title-sm text-sm font-bold text-on-surface whitespace-nowrap ml-1" data-testid="planning-period-label">
            {{ planningService.periodLabel() }}
          </span>
        </div>

        <!-- Recherche par nom de client ou numéro de chambre -->
        <div class="relative flex-1 min-w-0 max-w-md">
          <span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[18px] pointer-events-none">
            search
          </span>
          <input
            type="search"
            placeholder="Rechercher par nom de client ou chambre..."
            [value]="planningService.searchQuery()"
            (input)="onSearchInput($event)"
            data-testid="planning-search-input"
            class="w-full pl-9 pr-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/20 text-xs sm:text-sm text-on-surface placeholder:text-outline focus:outline-none focus:border-primary transition-colors"
          />
        </div>

        <!-- Un seul filtre : Toutes / Libres / Occupées -->
        <div
          class="inline-flex p-0.5 rounded-lg bg-surface-container-low border border-outline-variant/15 text-xs font-semibold shrink-0"
          role="group"
          aria-label="Filtre d'occupation"
          data-testid="planning-filter-group"
        >
          <button
            type="button"
            (click)="planningService.setFilterMode('ALL')"
            data-testid="filter-all"
            [class]="planningService.filterMode() === 'ALL'
              ? 'min-h-[44px] px-3 py-2 rounded bg-surface-container-lowest text-primary shadow-xs'
              : 'min-h-[44px] px-3 py-2 rounded text-outline hover:text-on-surface'"
          >
            Toutes
          </button>
          <button
            type="button"
            (click)="planningService.setFilterMode('FREE')"
            data-testid="filter-free"
            [class]="planningService.filterMode() === 'FREE'
              ? 'min-h-[44px] px-3 py-2 rounded bg-surface-container-lowest text-primary shadow-xs'
              : 'min-h-[44px] px-3 py-2 rounded text-outline hover:text-on-surface'"
          >
            Libres
          </button>
          <button
            type="button"
            (click)="planningService.setFilterMode('OCCUPIED')"
            data-testid="filter-occupied"
            [class]="planningService.filterMode() === 'OCCUPIED'
              ? 'min-h-[44px] px-3 py-2 rounded bg-surface-container-lowest text-primary shadow-xs'
              : 'min-h-[44px] px-3 py-2 rounded text-outline hover:text-on-surface'"
          >
            Occupées
          </button>
        </div>
      </section>

      <!-- Bandeau hors ligne : les actions restent possibles, elles partent dans l'outbox -->
      @if (!networkService.isOnline()) {
        <div
          class="mb-4 p-3 rounded-xl bg-amber-50 text-amber-900 border border-amber-700/40 text-xs sm:text-sm font-medium flex items-center gap-2 shadow-xs"
          role="status"
          aria-live="polite"
          data-testid="planning-offline-banner"
        >
          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">cloud_off</span>
          <span>
            Vous êtes hors ligne. Les modifications seront envoyées dès le retour du réseau.
          </span>
        </div>
      }

      <!-- Feedback opérateur (Toast rapide) -->
      @if (planningService.feedbackMessage(); as feedback) {
        <div
          class="mb-4 p-3 rounded-xl bg-primary/10 text-primary border border-primary/20 text-xs sm:text-sm font-medium flex items-center justify-between shadow-xs"
          role="status"
          data-testid="planning-feedback-message"
        >
          <div class="flex items-center gap-2">
            <span class="material-symbols-outlined text-[20px]">info</span>
            <span>{{ feedback }}</span>
          </div>
          <button
            type="button"
            (click)="planningService.feedbackMessage.set(null)"
            class="text-primary hover:opacity-75 cursor-pointer"
            aria-label="Fermer le message"
          >
            <span class="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      }

      <!-- 4. GRILLE PRINCIPALE, VUE SEMAINE (7 JOURS) - Visible sur Desktop (>= 768px) -->
      <section
        class="hidden md:block w-full max-w-full bg-surface-container-lowest border border-outline-variant/20 rounded-xl overflow-hidden shadow-xs relative"
        aria-label="Grille hebdomadaire du planning"
        data-testid="planning-desktop-grid"
      >
        <!-- En-tête des jours collant (sticky) pour rester visible pendant le scroll vertical -->
        <div
          class="sticky top-0 z-20 bg-surface grid grid-cols-[8rem_repeat(7,minmax(0,1fr))] border-b border-outline-variant/20 shadow-xs"
          data-testid="grid-header"
        >
          <!-- 1ère colonne : Chambre -->
          <div class="h-12 px-3 flex items-center bg-surface-container-low border-r border-outline-variant/20 font-label-md text-xs uppercase tracking-wider text-outline font-bold truncate">
            Chambre
          </div>

          <!-- 7 colonnes de jours (se partagent 100% de la largeur disponible sans débordement) -->
          @for (day of planningService.currentDays(); track day.dateIso) {
            <div
              class="h-12 px-2 flex flex-col justify-center items-center text-center border-r border-outline-variant/15 min-w-0"
              [class.bg-primary-container]="day.isToday"
              [class.text-on-primary-container]="day.isToday"
              [class.bg-surface-container-low]="day.isWeekend && !day.isToday"
              [class.font-bold]="day.isToday"
              [attr.data-testid]="'day-header-' + day.dayIndex"
              [attr.data-date-iso]="day.dateIso"
              [attr.data-is-today]="day.isToday ? 'true' : 'false'"
            >
              <span class="text-[11px] uppercase tracking-wider truncate w-full" [class.text-primary]="day.isToday">
                {{ day.name }}
              </span>
              <span class="text-xs sm:text-sm font-semibold truncate w-full" [class.text-primary]="day.isToday">
                {{ day.number }}
              </span>
            </div>
          }
        </div>

        <!-- Lignes = Chambres (12 clés de l'hôtel) -->
        <div class="flex flex-col divide-y divide-outline-variant/15" data-testid="grid-body">
          @for (room of planningService.filteredRooms(); track room.number) {
            <div
              class="grid grid-cols-[8rem_repeat(7,minmax(0,1fr))] relative min-h-14 items-stretch group hover:bg-surface-container-low/30 transition-colors"
              [attr.data-testid]="'room-row-' + room.number"
            >
              <!-- 1ère colonne = numéro + catégorie de la chambre -->
              <div
                class="col-start-1 col-end-2 h-full px-3 py-1.5 flex flex-col justify-center bg-surface-container-low/50 border-r border-outline-variant/20 min-w-0"
                style="grid-row: 1;"
              >
                <span class="font-title-sm text-xs sm:text-sm font-bold text-on-surface truncate">
                  Ch. {{ room.number }}
                </span>
                <span class="font-label-md text-[10px] text-outline uppercase tracking-wider truncate">
                  {{ room.category }}
                </span>
                @if (room.status === 'MAINTENANCE') {
                  <span
                    class="mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold text-rose-800 bg-rose-50 border border-rose-200 rounded px-1 py-0.5 leading-tight break-words [overflow-wrap:anywhere]"
                    [attr.data-testid]="'planning-maintenance-badge-' + room.number"
                    [title]="'Hors service : ' + (room.maintenanceReason || 'Problème signalé')"
                  >
                    Hors service : {{ room.maintenanceReason || 'Problème signalé' }}
                  </span>
                }
              </div>

              <!-- 7 cases de jours vides (clic sur une case vide : ouvre Nouvelle réservation) -->
              @for (day of planningService.currentDays(); track day.dateIso) {
                <div
                  [style.grid-column]="(day.dayIndex + 2) + ' / ' + (day.dayIndex + 3)"
                  style="grid-row: 1;"
                  class="h-full border-r border-outline-variant/10 cursor-pointer hover:bg-primary/5 transition-colors min-w-0"
                  [class.bg-primary-container]="day.isToday"
                  [class.bg-surface-container-low]="day.isWeekend && !day.isToday"
                  title="Cliquer pour réserver la chambre {{ room.number }} le {{ day.dateIso }}"
                  (click)="onEmptySlotClick(room.number, day.dateIso)"
                  [attr.data-testid]="'slot-' + room.number + '-' + day.dayIndex"
                ></div>
              }

              <!-- Barres de réservations (clic sur une barre : ouvre le panneau de détail) -->
              @for (res of room.reservations; track res.id) {
                <div
                  [style.grid-column]="(res.startDayIndex + 2) + ' / ' + (res.startDayIndex + res.durationDays + 2)"
                  style="grid-row: 1;"
                  class="z-10 self-center mx-1 h-9 rounded-lg px-2.5 flex items-center justify-between gap-1.5 cursor-pointer shadow-xs transition-transform hover:scale-[1.01] min-w-0"
                  [ngClass]="getReservationColorClass(res.status)"
                  (click)="onReservationClick(res.id, $event)"
                  [title]="res.guestName + ' (' + (res.status === 'CHECKED_OUT' || res.status === 'TERMINE' ? 'Parti' : res.status) + ') - Cliquer pour ouvrir le détail'"
                  [attr.data-res-status]="res.status"
                  [attr.data-testid]="'res-bar-' + res.id"
                >
                  <span class="truncate text-xs font-semibold block min-w-0 select-none" data-testid="res-guest-name">
                    {{ res.guestName }}
                  </span>
                  @if (res.status === 'CHECKED_OUT' || res.status === 'TERMINE') {
                    <span
                      class="shrink-0 rounded bg-slate-300/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-slate-800"
                      data-testid="res-bar-parti-badge"
                    >
                      Parti
                    </span>
                  }
                </div>
              }
            </div>
          } @empty {
            <div class="p-8 text-center text-outline text-sm">
              Aucune chambre ne correspond aux critères de recherche.
            </div>
          }
        </div>
      </section>

      <!-- Légende sous la grille -->
      <div
        class="hidden md:flex items-center gap-6 mt-3 px-2 text-xs text-outline font-medium"
        data-testid="planning-legend"
      >
        <div class="flex items-center gap-2">
          <span class="w-3 h-3 rounded-full bg-blue-500 shrink-0"></span>
          <span>Confirmée</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-3 h-3 rounded-full bg-emerald-600 shrink-0"></span>
          <span>En séjour</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-3 h-3 rounded-full bg-amber-500 shrink-0"></span>
          <span>Départ aujourd'hui</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="w-3 h-3 rounded-full bg-slate-400 shrink-0"></span>
          <span>Parti</span>
        </div>
      </div>

      <!-- ======================================================== -->
      <!-- VERSION MOBILE (ÉCRAN < 768 px)                          -->
      <!-- La grille disparaît. Remplacée par liste verticale par   -->
      <!-- jour avec sélecteur 7 pastilles et 3 sections.           -->
      <!-- ======================================================== -->
      <section class="block md:hidden w-full max-w-full" data-testid="planning-mobile-view">
        <!-- Sélecteur de jour : 7 pastilles qui tiennent sur la largeur -->
        <div class="grid grid-cols-7 gap-1 mb-4" data-testid="mobile-day-selector">
          @for (day of planningService.currentDays(); track day.dateIso) {
            <button
              type="button"
              (click)="selectedMobileDayIndex.set(day.dayIndex)"
              [class]="selectedMobileDayIndex() === day.dayIndex
                ? 'bg-primary text-on-primary font-bold py-2 rounded-xl shadow-xs flex flex-col items-center'
                : 'bg-surface-container-low text-on-surface py-2 rounded-xl flex flex-col items-center hover:bg-surface-container'"
              [attr.data-testid]="'mobile-pill-' + day.dayIndex"
            >
              <span class="text-[10px] uppercase font-semibold">{{ day.name }}</span>
              <span class="text-xs font-bold">{{ day.number }}</span>
            </button>
          }
        </div>

        <!-- 3 sections pour le jour choisi : Arrivées, Départs, En séjour -->
        <div class="flex flex-col gap-4">
          <!-- Section 1 : Arrivées du jour -->
          <div class="p-3 bg-surface-container-lowest border border-outline-variant/20 rounded-xl">
            <div class="flex items-center justify-between mb-2">
              <span class="font-title-sm text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[16px]">login</span>
                Arrivées ({{ mobileSectionReservations().arrivals.length }})
              </span>
            </div>
            <div class="flex flex-col gap-2">
              @for (res of mobileSectionReservations().arrivals; track res.id) {
                <div
                  (click)="planningService.openDetail(res.id)"
                  class="p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/15 flex items-center justify-between cursor-pointer hover:bg-surface-container"
                  [attr.data-testid]="'mobile-card-' + res.id"
                >
                  <div class="flex flex-col min-w-0">
                    <span class="font-bold text-xs text-on-surface truncate">{{ res.guestName }}</span>
                    <span class="text-[11px] text-outline">Chambre {{ res.roomNumber }}</span>
                  </div>
                  <app-status-badge status="FREE" label="Arrivée" [testId]="'mobile-badge-arrival-' + res.id"></app-status-badge>
                </div>
              } @empty {
                <span class="text-[11px] text-outline italic">Aucune arrivée prévue ce jour.</span>
              }
            </div>
          </div>

          <!-- Section 2 : Départs du jour -->
          <div class="p-3 bg-surface-container-lowest border border-outline-variant/20 rounded-xl">
            <div class="flex items-center justify-between mb-2">
              <span class="font-title-sm text-xs font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[16px]">logout</span>
                Départs ({{ mobileSectionReservations().departures.length }})
              </span>
            </div>
            <div class="flex flex-col gap-2">
              @for (res of mobileSectionReservations().departures; track res.id) {
                <div
                  (click)="planningService.openDetail(res.id)"
                  class="p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/15 flex items-center justify-between cursor-pointer hover:bg-surface-container"
                  [attr.data-testid]="'mobile-card-' + res.id"
                >
                  <div class="flex flex-col min-w-0">
                    <span class="font-bold text-xs text-on-surface truncate">{{ res.guestName }}</span>
                    <span class="text-[11px] text-outline">Chambre {{ res.roomNumber }}</span>
                  </div>
                  <app-status-badge status="CLEANING" label="Départ" [testId]="'mobile-badge-departure-' + res.id"></app-status-badge>
                </div>
              } @empty {
                <span class="text-[11px] text-outline italic">Aucun départ prévu ce jour.</span>
              }
            </div>
          </div>

          <!-- Section 3 : En séjour -->
          <div class="p-3 bg-surface-container-lowest border border-outline-variant/20 rounded-xl">
            <div class="flex items-center justify-between mb-2">
              <span class="font-title-sm text-xs font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[16px]">bed</span>
                En séjour ({{ mobileSectionReservations().staying.length }})
              </span>
            </div>
            <div class="flex flex-col gap-2">
              @for (res of mobileSectionReservations().staying; track res.id) {
                <div
                  (click)="planningService.openDetail(res.id)"
                  class="p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/15 flex items-center justify-between cursor-pointer hover:bg-surface-container"
                  [attr.data-testid]="'mobile-card-' + res.id"
                >
                  <div class="flex flex-col min-w-0">
                    <span class="font-bold text-xs text-on-surface truncate">{{ res.guestName }}</span>
                    <span class="text-[11px] text-outline">Chambre {{ res.roomNumber }}</span>
                  </div>
                  <app-status-badge status="OCCUPIED" label="En séjour" [testId]="'mobile-badge-staying-' + res.id"></app-status-badge>
                </div>
              } @empty {
                <span class="text-[11px] text-outline italic">Aucun client en séjour ce jour.</span>
              }
            </div>
          </div>
        </div>

        <!-- Bouton « + Nouvelle réservation » fixé en bas sur mobile -->
        <div class="fixed bottom-4 right-4 z-40 md:hidden">
          <button
            type="button"
            (click)="openNewReservation()"
            data-testid="mobile-floating-new-btn"
            class="px-4 py-3 rounded-full bg-primary text-on-primary font-bold shadow-lg flex items-center gap-2 text-sm hover:scale-105 active:scale-95 transition-all cursor-pointer"
          >
            <span class="material-symbols-outlined text-[20px]">add</span>
            <span>Nouvelle réservation</span>
          </button>
        </div>
      </section>

      <!-- ======================================================== -->
      <!-- 5. PANNEAU DE DÉTAIL (TIROIR DESKTOP / FENÊTRE BAS MOBILE) -->
      <!-- Client, chambre, dates, nombre de nuits, total, reste à  -->
      <!-- payer, et 4 boutons : Modifier, Prolonger, Check-in/out, -->
      <!-- Annuler. Rien d'autre.                                   -->
      <!-- ======================================================== -->
      @if (planningService.selectedReservation(); as detail) {
        <!-- Backdrop -->
        <div
          class="fixed inset-0 bg-black/40 z-40 backdrop-blur-xs transition-opacity"
          (click)="planningService.closeDetail()"
          data-testid="drawer-backdrop"
        ></div>

        <!-- Drawer -->
        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby="drawer-title"
          data-testid="planning-detail-drawer"
          class="fixed right-0 top-0 bottom-0 w-full sm:w-96 max-w-full bg-surface z-50 shadow-2xl flex flex-col justify-between border-l border-outline-variant/20 p-6 overflow-y-auto"
          [class.max-md:bottom-0]="true"
          [class.max-md:top-auto]="true"
          [class.max-md:max-h-[85vh]]="true"
          [class.max-md:rounded-t-2xl]="true"
          [class.max-md:border-t]="true"
        >
          <!-- En-tête du tiroir -->
          <div class="flex flex-col gap-4">
            <div class="flex items-center justify-between">
              <span id="drawer-title" class="font-label-md text-xs uppercase tracking-wider text-outline font-semibold">
                Détail de la réservation
              </span>
              <button
                type="button"
                (click)="planningService.closeDetail()"
                data-testid="drawer-close-btn"
                class="w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg hover:bg-surface-container flex items-center justify-center text-outline hover:text-on-surface cursor-pointer"
                aria-label="Fermer le panneau"
              >
                <span class="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <!-- Fiche d'information stricte (6 champs demandés) -->
            <div class="flex flex-col gap-3 py-2 border-y border-outline-variant/15 text-sm">
              <!-- 1. Client -->
              <div class="flex flex-col">
                <span class="text-xs text-outline font-medium">Client</span>
                <span class="font-bold text-base text-on-surface" data-testid="drawer-client-name">
                  {{ detail.guestName }}
                </span>
              </div>

              <!-- 2. Chambre -->
              <div class="flex flex-col">
                <span class="text-xs text-outline font-medium">Chambre</span>
                <span class="font-semibold text-on-surface" data-testid="drawer-room-number">
                  {{ detail.roomCategory }}
                </span>
              </div>

              <!-- 3. Dates -->
              <div class="flex flex-col">
                <span class="text-xs text-outline font-medium">Dates du séjour</span>
                <span class="font-semibold text-on-surface" data-testid="drawer-dates">
                  Du {{ detail.checkInDate }} au {{ detail.checkOutDate }}
                </span>
              </div>

              <!-- 4. Nombre de nuits -->
              <div class="flex flex-col">
                <span class="text-xs text-outline font-medium">Nombre de nuits</span>
                <span class="font-semibold text-on-surface" data-testid="drawer-nights">
                  {{ detail.nights }} nuit{{ detail.nights > 1 ? 's' : '' }}
                </span>
              </div>

              <!-- 5. Total (visible uniquement avec la permission voir_montants) -->
              @if (canViewAmounts()) {
                <div class="flex items-center justify-between">
                  <span class="text-xs text-outline font-medium">Total séjour</span>
                  <span class="font-bold text-on-surface" data-testid="drawer-total">
                    {{ formatAmount(detail.folio.totalFcfa) }}
                  </span>
                </div>

                <!-- 6. Reste à payer -->
                <div class="flex items-center justify-between">
                  <span class="text-xs text-outline font-medium">Reste à payer</span>
                  <span
                    class="font-bold"
                    [class.text-error]="detail.folio.remainingFcfa > 0"
                    [class.text-emerald-700]="detail.folio.remainingFcfa === 0"
                    data-testid="drawer-remaining"
                  >
                    {{ formatAmount(detail.folio.remainingFcfa) }}
                  </span>
                </div>
              }
            </div>
          </div>

          <!-- Actions du tiroir -->
          <div class="flex flex-col gap-2.5 pt-4 mt-auto" data-testid="drawer-actions">
            @if (detail.status === 'CHECKED_OUT' || detail.status === 'TERMINE') {
              <div
                class="rounded-xl border border-slate-300 bg-slate-100 px-3 py-2.5 text-xs font-bold text-slate-700 flex items-center gap-2"
                data-testid="drawer-checked-out-badge"
              >
                <span class="material-symbols-outlined text-[18px]">check_circle</span>
                <span>Départ effectué (Parti) — Chambre en nettoyage</span>
              </div>
            } @else {
              <!-- Bouton 1 : Modifier -->
              <app-action-button
                label="Modifier"
                icon="edit"
                variant="outline"
                color="neutral"
                testId="drawer-btn-modifier"
                (action)="onModifier(detail.id)"
              ></app-action-button>

              <!-- Bouton 2 : Prolonger -->
              <app-action-button
                label="Prolonger (+1 nuit)"
                icon="more_time"
                variant="outline"
                color="neutral"
                testId="drawer-btn-prolonger"
                (action)="onProlonger(detail.id)"
              ></app-action-button>

              <!-- Bouton 3 : Check-in ou Check-out selon l'état -->
              <app-action-button
                [label]="
                  detail.status === 'EN_SEJOUR' || detail.status === 'DEPART_AUJ' || detail.status === 'CHECKOUT'
                    ? 'Check-out'
                    : 'Check-in'
                "
                [icon]="
                  detail.status === 'EN_SEJOUR' || detail.status === 'DEPART_AUJ' || detail.status === 'CHECKOUT'
                    ? 'logout'
                    : 'login'
                "
                variant="solid"
                [color]="
                  detail.status === 'EN_SEJOUR' || detail.status === 'DEPART_AUJ' || detail.status === 'CHECKOUT'
                    ? 'amber'
                    : 'success'
                "
                testId="drawer-btn-checkin-checkout"
                (action)="onToggleCheckInOut(detail.id)"
              ></app-action-button>

              <!-- Bouton 4 : Annuler -->
              <app-action-button
                label="Annuler la réservation"
                icon="cancel"
                variant="outline"
                color="danger"
                testId="drawer-btn-annuler"
                (action)="requestCancel(detail.id)"
              ></app-action-button>
            }

            @if (pendingCancelId() === detail.id) {
              <div
                class="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 space-y-2"
                role="alertdialog"
                aria-label="Confirmer l'annulation"
                data-testid="drawer-cancel-confirm"
              >
                <p class="font-semibold">Voulez-vous vraiment annuler cette réservation ?</p>
                <div class="flex flex-wrap gap-2 justify-end">
                  <button
                    type="button"
                    (click)="dismissCancel()"
                    class="min-h-[44px] px-4 rounded-lg border border-outline-variant/40 bg-surface-container-lowest text-on-surface font-semibold cursor-pointer"
                    data-testid="drawer-btn-cancel-dismiss"
                  >
                    Non, garder
                  </button>
                  <button
                    type="button"
                    (click)="onAnnuler(detail.id)"
                    class="min-h-[44px] px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer"
                    data-testid="drawer-btn-cancel-confirm"
                  >
                    Oui, annuler
                  </button>
                </div>
              </div>
            }
          </div>
        </aside>
      }
      }
    </div>
  `
})
export class PlanningPageComponent {
  readonly planningService: PlanningService;
  readonly modalService: ReservationModalService;
  readonly networkService: NetworkService;

  private readonly roomsService: RoomsService | null = null;

  /** Choix mémorisé entre « Chambres » et « Salle de séminaire » */
  readonly activePlanningTab = signal<'rooms' | 'seminar'>('rooms');
  /** Réservation en attente de confirmation d'annulation (confirmation intégrée). */
  readonly pendingCancelId = signal<string | null>(null);

  constructor(
    planningService?: PlanningService,
    modalService?: ReservationModalService,
    roomsService?: RoomsService,
    networkService?: NetworkService
  ) {
    this.planningService = planningService ?? inject(PlanningService);
    this.modalService = modalService ?? inject(ReservationModalService);
    if (networkService) {
      this.networkService = networkService;
    } else {
      try {
        this.networkService = inject(NetworkService);
      } catch {
        this.networkService = new NetworkService();
      }
    }
    if (roomsService) {
      this.roomsService = roomsService;
    } else {
      try {
        this.roomsService = inject(RoomsService, { optional: true });
      } catch {
        this.roomsService = null;
      }
    }
    this.restoreInitialPlanningTab();
  }

  private restoreInitialPlanningTab(): void {
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        const tabParam = params.get('tab');
        if (tabParam === 'seminaire' || tabParam === 'seminar') {
          this.selectPlanningTab('seminar');
          return;
        }
        if (tabParam === 'chambres' || tabParam === 'rooms') {
          this.selectPlanningTab('rooms');
          return;
        }
      } catch {
        // Ignorer
      }
    }
    if (typeof localStorage !== 'undefined') {
      try {
        const saved = localStorage.getItem(PLANNING_TAB_STORAGE_KEY);
        if (saved === 'seminar' || saved === 'rooms') {
          this.activePlanningTab.set(saved);
        }
      } catch {
        // Ignorer
      }
    }
  }

  selectPlanningTab(tab: 'rooms' | 'seminar'): void {
    this.activePlanningTab.set(tab);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(PLANNING_TAB_STORAGE_KEY, tab);
      } catch {
        // Ignorer
      }
    }
  }

  readonly canViewAmounts = computed(() =>
    this.roomsService ? this.roomsService.canViewAmounts() : true,
  );

  readonly roomAlertsCount = computed(() =>
    this.roomsService?.canReceiveRoomAlerts() ? (this.roomsService?.unreadAlertsCount() ?? 0) : 0,
  );
  readonly latestRoomAlert = computed(() =>
    this.roomsService?.canReceiveRoomAlerts()
      ? (this.roomsService?.roomAlerts().find((a) => !a.read) ?? null)
      : null,
  );

  acknowledgePlanningAlerts(): void {
    this.roomsService?.markAllAlertsRead();
  }

  /** Index du jour actif sur mobile (0 à 6) */
  readonly selectedMobileDayIndex = signal<number>(0);

  /** Calcul des sections pour le jour mobile actif */
  readonly mobileSectionReservations = computed(() => {
    const dayIndex = this.selectedMobileDayIndex();
    const days = this.planningService.currentDays();
    if (days.length === 0) {
      return { arrivals: [], departures: [], staying: [] };
    }

    const todayIso = this.planningService.todayIso();
    const currentDayIso = days[dayIndex]?.dateIso || todayIso;
    const isTodayColumn = currentDayIso === todayIso;
    // Exclure les réservations déjà clôturées (TERMINE / CHECKED_OUT) ou annulées
    const active = this.planningService
      .allReservations()
      .filter((r) => !isInactivePlanningStatus(r.status));

    // Arrivées : clients attendus ce jour-là dont le check-in n'a pas encore été fait
    const arrivals = active.filter(
      (r) =>
        r.checkInDate === currentDayIso &&
        r.status !== 'EN_SEJOUR' &&
        r.status !== 'DEPART_AUJ' &&
        r.status !== 'CHECKOUT',
    );
    const departures = active.filter(
      (r) => r.checkOutDate === currentDayIso || (r.status === 'DEPART_AUJ' && isTodayColumn),
    );
    // En séjour : clients présents ce jour-là (y compris arrivés aujourd'hui et déjà check-in)
    const staying = active.filter((r) => {
      if (r.checkOutDate === currentDayIso || (r.status === 'DEPART_AUJ' && isTodayColumn)) {
        return false;
      }
      if (r.checkInDate === currentDayIso) {
        return r.status === 'EN_SEJOUR';
      }
      return r.checkInDate < currentDayIso && r.checkOutDate > currentDayIso;
    });

    return { arrivals, departures, staying };
  });

  /** Écoute de la touche Échap pour fermer le panneau de détail */
  @HostListener('document:keydown.escape')
  onEscapePressed(): void {
    if (this.planningService.selectedReservationId()) {
      this.planningService.closeDetail();
    }
  }

  onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.planningService.setSearchQuery(input.value);
  }

  onEmptySlotClick(roomNumber: string, dateIso: string): void {
    const checkOutIso = addDaysToIso(dateIso, 1);

    const category = this.getCategoryForRoom(roomNumber);
    this.modalService.open({
      roomNumber,
      category,
      checkInDate: dateIso,
      checkOutDate: checkOutIso
    });
  }

  openNewReservation(roomNumber?: string, dateIso?: string): void {
    const arrival = dateIso || this.planningService.todayIso();
    const departure = addDaysToIso(arrival, 1);

    this.modalService.open({
      roomNumber: roomNumber || undefined,
      category: roomNumber ? this.getCategoryForRoom(roomNumber) : undefined,
      checkInDate: arrival,
      checkOutDate: departure
    });
  }

  onReservationClick(reservationId: string, event: Event): void {
    event.stopPropagation();
    this.planningService.openDetail(reservationId);
  }

  // --- 4 Actions du Tiroir ---

  onModifier(reservationId: string): void {
    const res = this.planningService.modifyReservation(reservationId);
    if (!res) return;

    this.planningService.closeDetail();
    this.modalService.open({
      editReservationId: res.id,
      roomNumber: res.roomNumber,
      category: this.getCategoryForRoom(res.roomNumber),
      checkInDate: res.checkInDate,
      checkOutDate: res.checkOutDate,
      guestId: res.guestId,
      guestName: res.guestName,
      guestPhone: res.contactPhone,
      adultsCount: res.adultsCount,
      childrenCount: res.childrenCount,
      depositFcfa: res.depositFcfa,
      notes: res.notes,
    });
  }

  onProlonger(reservationId: string): void {
    this.planningService.extendReservation(reservationId, 1);
  }

  onToggleCheckInOut(reservationId: string): void {
    this.planningService.toggleCheckInCheckOut(reservationId);
  }

  /** Ouvre la confirmation intégrée (plus de window.confirm natif). */
  requestCancel(reservationId: string): void {
    this.pendingCancelId.set(reservationId);
  }

  dismissCancel(): void {
    this.pendingCancelId.set(null);
  }

  /** Annulation effective, appelée après confirmation dans le tiroir. */
  onAnnuler(reservationId: string): void {
    this.pendingCancelId.set(null);
    this.planningService.cancelReservation(reservationId);
  }

  getReservationColorClass(status: ReservationStatusType): string {
    switch (status) {
      case 'EN_SEJOUR':
        return 'bg-emerald-100 text-emerald-950 border border-emerald-300';
      case 'DEPART_AUJ':
      case 'CHECKOUT':
        return 'bg-amber-100 text-amber-950 border border-amber-300';
      case 'TERMINE':
      case 'CHECKED_OUT':
        return 'bg-slate-200 text-slate-600 border border-slate-300 opacity-85';
      case 'ANNULE':
      case 'CANCELLED':
        return 'bg-rose-50 text-rose-800 border border-rose-200';
      case 'CONFIRME':
      case 'ARRIVEE_AUJ':
      default:
        return 'bg-blue-100 text-blue-900 border border-blue-300';
    }
  }

  formatAmount(amount: number): string {
    return formatFcfa(amount);
  }

  private getCategoryForRoom(roomNumber: string): 'Standard' | 'Confort' | 'Appartement' | undefined {
    const room = this.planningService.filteredRooms().find((r) => r.number === roomNumber);
    const raw = room?.category;
    if (raw === 'Standard' || raw === 'Confort' || raw === 'Appartement') {
      return raw;
    }
    return undefined;
  }
}
