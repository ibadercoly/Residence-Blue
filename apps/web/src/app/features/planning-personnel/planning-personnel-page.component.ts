import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  PLANNING_TRADE_LABELS,
  SHIFT_REPLACEMENT_STATUS_LABELS,
  ShiftEmployeeSummaryDto,
  ShiftReplacementRequestDto,
  ShiftTemplateDto,
  WORK_SHIFT_STATUS_LABELS,
  WorkShiftDto,
  WorkShiftStatus,
  addDaysToDateKey,
  canViewTeamPlanning,
  getDakarDateKey,
  getWeekStartMondayKey,
  normalizeLegacyRole,
} from '@residence-blue/shared';
import { NetworkService } from '../../core/offline/network.service';
import { AuthService } from '../../core/services/auth.service';
import { ShiftsService } from '../../core/services/shifts.service';
import { ModalShellComponent } from '../../shared/components/modal-shell/modal-shell.component';

interface DayColumn {
  dateKey: string;
  label: string;
  shortLabel: string;
  dayNameShort: string;
  dayMonthShort: string;
  dayCardTitle: string;
}

export interface TradeFilterOption {
  key: string;
  label: string;
  icon: string;
  count: number;
}

const TRADE_OPTION_META: Record<string, { label: string; icon: string; order: number }> = {
  CUISINIER: { label: 'Cuisine', icon: 'restaurant', order: 1 },
  HOUSEKEEPING: { label: 'Ménage', icon: 'cleaning_services', order: 2 },
  MAINTENANCE: { label: 'Technique', icon: 'build', order: 3 },
  RECEPTION: { label: 'Réception', icon: 'support_agent', order: 4 },
  RESTAURANT: { label: 'Restaurant', icon: 'local_bar', order: 5 },
  SERVEUR: { label: 'Service', icon: 'room_service', order: 6 },
  DIRECTION: { label: 'Direction', icon: 'badge', order: 7 },
  COMPTABLE: { label: 'Comptable', icon: 'calculate', order: 8 },
};

const SHORT_WEEKDAYS_FR: Record<number, string> = {
  0: 'Dim',
  1: 'Lun',
  2: 'Mar',
  3: 'Mer',
  4: 'Jeu',
  5: 'Ven',
  6: 'Sam',
};

const CAPITALIZED_MONTHS_SHORT_FR = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

const MONTHS_FULL_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

@Component({
  selector: 'app-planning-personnel-page',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block w-full max-w-full overflow-x-hidden box-border',
  },
  styles: [`
    :host {
      display: block;
      width: 100%;
      max-width: 100%;
      overflow-x: hidden;
      box-sizing: border-box;
    }
    .team-header-shell {
      container-type: inline-size;
      width: 100%;
      box-sizing: border-box;
      border-bottom: 1px solid rgb(var(--rb-outline-variant) / 0.35);
      padding-bottom: 16px;
    }
    .team-header-layout {
      display: grid;
      width: 100%;
      box-sizing: border-box;
      gap: 16px;
      align-items: center;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        "title action"
        "nav nav"
        "filters filters";
    }
    .team-header-title {
      grid-area: title;
      min-width: 0;
    }
    .team-header-action {
      grid-area: action;
      justify-self: end;
    }
    .team-header-nav {
      grid-area: nav;
      width: 100%;
      min-width: 0;
    }
    .team-header-filters {
      grid-area: filters;
      width: 100%;
      min-width: 0;
    }
    .segmented-filters-bar {
      display: grid;
      width: 100%;
      gap: 6px;
      padding: 4px;
      border-radius: 14px;
      background-color: rgb(var(--rb-surface-container-low));
      border: 1px solid rgb(var(--rb-outline-variant) / 0.45);
      grid-template-columns: repeat(auto-fit, minmax(156px, 1fr));
      box-sizing: border-box;
    }
    .segmented-filters-bar.segmented-mobile-two-cols {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .segment-pill-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      min-height: 48px;
      min-width: 0;
      padding: 6px 8px;
      border-radius: 10px;
      font-size: 16px;
      font-weight: 700;
      line-height: 1.2;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
    }
    @media (min-width: 800px) and (max-width: 1099px) {
      .team-header-layout {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
      }
      .team-header-title {
        flex: 1 1 260px;
      }
      .team-header-action {
        flex: 0 0 auto;
        order: 2;
      }
      .team-header-nav {
        width: auto;
        order: 3;
      }
      .team-header-filters {
        flex: 1 1 320px;
        width: 100%;
        order: 4;
      }
      .segmented-filters-bar,
      .segmented-filters-bar.segmented-mobile-two-cols {
        width: 100%;
        grid-template-columns: repeat(auto-fit, minmax(156px, 1fr));
      }
    }
    @media (min-width: 1100px) {
      .team-header-layout {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        min-height: 72px;
      }
      .team-header-title {
        flex: 1 1 250px;
        order: 1;
      }
      .team-header-nav {
        flex: 0 0 auto;
        width: auto;
        order: 2;
      }
      .team-header-filters {
        flex: 1 1 560px;
        width: auto;
        order: 3;
      }
      .team-header-action {
        flex: 0 0 auto;
        margin-left: auto;
        order: 4;
      }
      .segmented-filters-bar,
      .segmented-filters-bar.segmented-mobile-two-cols {
        width: 100%;
        grid-template-columns: repeat(auto-fit, minmax(156px, 1fr));
      }
    }
    @container (min-width: 1320px) {
      .team-header-layout {
        flex-wrap: nowrap;
        min-height: 72px;
      }
      .team-header-title {
        flex: 0 1 auto;
      }
      .team-header-action {
        margin-left: 0;
      }
    }
    .planning-grid-desktop {
      display: grid;
      width: 100%;
      box-sizing: border-box;
      grid-template-columns: minmax(118px, 1.3fr) repeat(7, minmax(0, 1fr));
    }
    @media (min-width: 1280px) {
      .planning-grid-desktop {
        grid-template-columns: minmax(160px, 1.35fr) repeat(7, minmax(100px, 1fr));
      }
    }
  `],
  template: `
    <div
      data-testid="planning-personnel-page"
      class="w-full max-w-full overflow-x-hidden box-border mx-auto px-3 md:px-0 py-6 space-y-6 font-['Manrope'] text-[16px] sm:text-[18px] text-on-surface"
    >
      <!-- En-tête de la page -->
      <header class="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div class="min-w-0 space-y-1">
          <h1 class="text-2xl sm:text-3xl font-extrabold text-[#0A2540] tracking-tight flex items-center gap-3">
            <span class="material-symbols-outlined text-[30px] text-[#005e6a]" aria-hidden="true">
              badge
            </span>
            <span>Planning du personnel</span>
          </h1>
          <p class="text-[18px] text-slate-700">
            Équipes Matin / Soir, horaires adaptés et remplacements validés &bull; Thiès
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-3">
          @if (!isOnline()) {
            <span
              data-testid="planning-offline-badge"
              class="inline-flex min-h-[64px] items-center gap-2 rounded-xl border border-amber-400 bg-amber-100 px-4 py-2 text-[18px] font-bold text-amber-950"
            >
              <span class="material-symbols-outlined text-[22px]" aria-hidden="true">cloud_off</span>
              <span>Mode hors ligne (synchronisation en attente)</span>
            </span>
          }

          <button
            type="button"
            data-testid="tab-mon-planning"
            (click)="setTab('my')"
            [class]="
              activeTab() === 'my'
                ? 'inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#0A2540] px-5 py-3 text-[18px] font-bold text-white shadow-sm cursor-pointer'
                : 'inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-[18px] font-bold text-[#0A2540] hover:bg-slate-50 cursor-pointer'
            "
          >
            <span class="material-symbols-outlined text-[22px]" aria-hidden="true">person_check</span>
            <span>Mon planning</span>
          </button>

          @if (canViewTeamPlanning()) {
            <button
              type="button"
              data-testid="tab-planning-global"
              (click)="setTab('global')"
              [class]="
                activeTab() === 'global'
                  ? 'inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#005e6a] px-5 py-3 text-[18px] font-bold text-white shadow-sm cursor-pointer'
                  : 'inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-[18px] font-bold text-[#0A2540] hover:bg-slate-50 cursor-pointer'
              "
            >
              <span class="material-symbols-outlined text-[22px]" aria-hidden="true">calendar_view_week</span>
              <span>Planning global</span>
            </button>
          }
        </div>
      </header>

      <!-- Messages de retour -->
      @if (shiftsService.errorMessage(); as errorMsg) {
        <div
          role="alert"
          data-testid="planning-error-banner"
          class="flex items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-5 py-4 text-[18px] font-bold text-rose-950"
        >
          <span class="material-symbols-outlined text-[24px] text-rose-800 shrink-0" aria-hidden="true">error</span>
          <span>{{ errorMsg }}</span>
        </div>
      }

      @if (shiftsService.successMessage(); as successMsg) {
        <div
          role="status"
          data-testid="planning-success-banner"
          class="flex items-center gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 px-5 py-4 text-[18px] font-bold text-emerald-950"
        >
          <span class="material-symbols-outlined text-[24px] text-emerald-800 shrink-0" aria-hidden="true">check_circle</span>
          <span>{{ successMsg }}</span>
        </div>
      }

      @if (staffHoursExportError(); as exportError) {
        <div
          role="alert"
          data-testid="staff-hours-export-error"
          class="flex items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-5 py-4 text-[18px] font-bold text-rose-950"
        >
          <span class="material-symbols-outlined text-[24px] text-rose-800 shrink-0" aria-hidden="true">picture_as_pdf</span>
          <span>{{ exportError }}</span>
        </div>
      }

      <!-- Notifications récentes du planning -->
      @if (notifications().length > 0) {
        <section
          data-testid="shift-notifications-section"
          class="rounded-2xl border border-sky-300 bg-sky-50 p-5 space-y-3"
        >
          <h2 class="flex items-center gap-2 text-[20px] font-bold text-[#0A2540]">
            <span class="material-symbols-outlined text-[24px] text-sky-900" aria-hidden="true">notifications_active</span>
            <span>Rappels et informations récentes</span>
          </h2>
          <ul class="space-y-2">
            @for (notif of notifications().slice(0, 4); track notif.id) {
              <li class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white px-4 py-3 text-[18px] text-slate-900">
                <div class="flex items-start gap-2 min-w-0">
                  <span class="material-symbols-outlined text-[22px] text-sky-900 shrink-0 mt-0.5" aria-hidden="true">
                    {{ notif.type === 'SHIFT_REMINDER' ? 'alarm' : 'info' }}
                  </span>
                  <div class="min-w-0">
                    <p class="font-bold text-[#0A2540]">{{ notif.title }}</p>
                    <p class="text-[18px] text-slate-700">{{ notif.detail }}</p>
                  </div>
                </div>
              </li>
            }
          </ul>
        </section>
      }

      <!-- ONGLET 1 : MON PLANNING (Employé) -->
      @if (activeTab() === 'my') {
        <div class="space-y-6" data-testid="section-mon-planning">
          <!-- Demandes reçues où je suis proposé comme remplaçant -->
          @if (pendingColleagueRequests().length > 0) {
            <section
              data-testid="incoming-replacements-section"
              class="rounded-2xl border border-amber-400 bg-amber-50 p-5 space-y-4"
            >
              <h2 class="flex items-center gap-2 text-[20px] font-bold text-[#0A2540]">
                <span class="material-symbols-outlined text-[24px] text-amber-900" aria-hidden="true">swap_horiz</span>
                <span>Demandes de remplacement qui vous concernent ({{ pendingColleagueRequests().length }})</span>
              </h2>
              <div class="space-y-3">
                @for (req of pendingColleagueRequests(); track req.id) {
                  <div
                    [attr.data-testid]="'incoming-replacement-card-' + req.id"
                    class="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xl border border-amber-300 bg-white p-4"
                  >
                    <div class="space-y-1 min-w-0">
                      <p class="text-[18px] font-bold text-[#0A2540]">
                        {{ req.demandeur?.fullName }} souhaite être remplacé(e)
                      </p>
                      <p class="text-[18px] text-slate-800">
                        Le {{ formatDateFr(req.shift?.date || '') }} ({{ req.shift?.heureDebut }}–{{ req.shift?.heureFin }})
                      </p>
                      <p class="text-[18px] text-slate-700">Motif : {{ req.motif }}</p>
                    </div>
                    <button
                      type="button"
                      (click)="openColleagueModal(req)"
                      [attr.data-testid]="'btn-repondre-remplacement-' + req.id"
                      class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#0A2540] hover:bg-[#14375a] px-6 py-3 text-[18px] font-bold text-white cursor-pointer shrink-0"
                    >
                      <span class="material-symbols-outlined text-[22px]" aria-hidden="true">thumbs_up_down</span>
                      <span>Accepter ou refuser</span>
                    </button>
                  </div>
                }
              </div>
            </section>
          }

          <!-- Mes services à venir (Aujourd'hui + 7 jours) -->
          <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 class="flex items-center gap-2 text-[20px] font-bold text-[#0A2540]">
                <span class="material-symbols-outlined text-[24px] text-[#005e6a]" aria-hidden="true">event_note</span>
                <span>Mes services (aujourd’hui + 7 prochains jours)</span>
              </h2>
              <button
                type="button"
                (click)="refreshMyView()"
                data-testid="btn-refresh-my-shifts"
                class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-[18px] font-bold text-[#0A2540] hover:bg-slate-50 cursor-pointer"
              >
                <span class="material-symbols-outlined text-[22px]" aria-hidden="true">refresh</span>
                <span>Actualiser</span>
              </button>
            </div>

            @if (myShifts().length === 0) {
              <div
                data-testid="my-shifts-empty"
                class="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-5 text-[18px] text-slate-800"
              >
                <span class="material-symbols-outlined text-[24px] text-slate-700" aria-hidden="true">event_busy</span>
                <span>Aucun service planifié pour les 7 prochains jours.</span>
              </div>
            } @else {
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="my-shifts-list">
                @for (shift of myShifts(); track shift.id) {
                  <article
                    [attr.data-testid]="'my-shift-card-' + shift.id"
                    class="rounded-2xl border border-slate-300 bg-slate-50 p-5 flex flex-col justify-between gap-4"
                  >
                    <div class="space-y-2">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="text-[20px] font-extrabold text-[#0A2540]">
                          {{ formatDateFr(shift.date) }}
                        </span>
                        <span
                          [attr.data-testid]="'shift-status-' + shift.id"
                          [class]="statusBadgeClass(shift.statut)"
                        >
                          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                            {{ statusIcon(shift.statut) }}
                          </span>
                          <span>{{ statusLabel(shift.statut) }}</span>
                        </span>
                      </div>

                      <p class="text-[18px] font-bold text-slate-900 flex items-center gap-2">
                        <span class="material-symbols-outlined text-[22px] text-[#005e6a]" aria-hidden="true">schedule</span>
                        <span>{{ shift.heureDebut }} &ndash; {{ shift.heureFin }}</span>
                        @if (shift.template?.nom; as templateNom) {
                          <span class="text-slate-700 font-semibold">({{ templateNom }})</span>
                        }
                      </p>

                      @if (shift.notes) {
                        <p class="text-[18px] text-slate-700">{{ shift.notes }}</p>
                      }

                      @if (latestRequestForShift(shift); as req) {
                        <div class="mt-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-[18px]">
                          <p class="font-bold text-[#0A2540] flex items-center gap-2">
                            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">
                              {{ replacementIcon(req.statut) }}
                            </span>
                            <span>{{ replacementLabel(req.statut) }}</span>
                          </p>
                          <p class="text-slate-700 mt-1">
                            Remplaçant proposé : {{ req.remplacant?.fullName }}
                          </p>
                          @if (req.refusMotif) {
                            <p class="text-rose-900 font-semibold mt-1">
                              Motif du refus : {{ req.refusMotif }}
                            </p>
                          }
                        </div>
                      }
                    </div>

                    @if (canRequestReplacement(shift)) {
                      <button
                        type="button"
                        (click)="openRequestReplacementModal(shift)"
                        [attr.data-testid]="'btn-je-ne-peux-pas-venir-' + shift.id"
                        class="inline-flex w-full min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-[#0A2540] bg-white hover:bg-slate-100 px-5 py-3 text-[18px] font-bold text-[#0A2540] cursor-pointer"
                      >
                        <span class="material-symbols-outlined text-[22px]" aria-hidden="true">person_add_disabled</span>
                        <span>Je ne peux pas venir</span>
                      </button>
                    }
                  </article>
                }
              </div>
            }
          </section>

          <!-- Historique des demandes que j'ai envoyées -->
          @if (outgoingRequests().length > 0) {
            <section class="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <h2 class="flex items-center gap-2 text-[20px] font-bold text-[#0A2540]">
                <span class="material-symbols-outlined text-[24px] text-slate-800" aria-hidden="true">history</span>
                <span>Suivi de mes demandes de remplacement</span>
              </h2>
              <ul class="space-y-3">
                @for (req of outgoingRequests(); track req.id) {
                  <li class="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[18px]">
                    <div>
                      <p class="font-bold text-[#0A2540]">
                        {{ formatDateFr(req.shift?.date || '') }} ({{ req.shift?.heureDebut }}–{{ req.shift?.heureFin }})
                        &rarr; {{ req.remplacant?.fullName }}
                      </p>
                      <p class="text-slate-700">Motif : {{ req.motif }}</p>
                      @if (req.refusMotif) {
                        <p class="text-rose-900 font-semibold">Refus : {{ req.refusMotif }}</p>
                      }
                    </div>
                    <span class="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-1.5 font-bold text-slate-900 shrink-0">
                      <span class="material-symbols-outlined text-[20px]" aria-hidden="true">{{ replacementIcon(req.statut) }}</span>
                      <span>{{ replacementLabel(req.statut) }}</span>
                    </span>
                  </li>
                }
              </ul>
            </section>
          }
        </div>
      }

      <!-- ONGLET 2 : PLANNING GLOBAL (Direction en écriture, Réception en lecture seule) -->
      @if (activeTab() === 'global' && canViewTeamPlanning()) {
        <div class="space-y-6" data-testid="section-planning-global">
          <!-- Demandes en attente Direction -->
          @if (isDirector() && pendingDirection().length > 0) {
            <section
              data-testid="global-pending-direction-section"
              class="rounded-2xl border border-amber-400 bg-amber-50 p-5 space-y-4"
            >
              <h2 class="flex items-center gap-2 text-[20px] font-bold text-[#0A2540]">
                <span class="material-symbols-outlined text-[24px] text-amber-900" aria-hidden="true">pending_actions</span>
                <span>Demandes de remplacement en attente Direction ({{ pendingDirection().length }})</span>
              </h2>
              <div class="space-y-3">
                @for (req of pendingDirection(); track req.id) {
                  <div
                    [attr.data-testid]="'direction-pending-item-' + req.id"
                    class="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xl border border-amber-300 bg-white p-4"
                  >
                    <div class="space-y-1 text-[18px]">
                      <p class="font-bold text-[#0A2540]">
                        {{ req.demandeur?.fullName }} &rarr; {{ req.remplacant?.fullName }}
                      </p>
                      <p class="text-slate-800">
                        {{ formatDateFr(req.shift?.date || '') }} ({{ req.shift?.heureDebut }}–{{ req.shift?.heureFin }})
                        &bull; Motif : {{ req.motif }}
                      </p>
                    </div>
                    <button
                      type="button"
                      (click)="openDirectionValidateModal(req)"
                      [attr.data-testid]="'btn-direction-validate-' + req.id"
                      class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#005e6a] hover:bg-[#004953] px-6 py-3 text-[18px] font-bold text-white cursor-pointer shrink-0"
                    >
                      <span class="material-symbols-outlined text-[22px]" aria-hidden="true">fact_check</span>
                      <span>Valider ou refuser</span>
                    </button>
                  </div>
                }
              </div>
            </section>
          }

          <!-- Barre de contrôle hebdomadaire et grille moderne -->
          <section
            class="w-full max-w-full box-border rounded-2xl border border-outline-variant/40 bg-surface-container-lowest p-4 shadow-[0_2px_12px_rgba(10,37,64,0.06)] space-y-5"
          >
            <!-- En-tête adaptatif : 4 blocs alignés (titre + semaine, navigation, barre segmentée, bouton action) -->
            <div data-testid="global-toolbar" class="team-header-shell">
              <span class="sr-only" aria-live="polite" data-testid="week-live-announcement">
                {{ weekSubtitleLabel() }}
              </span>

              <div class="team-header-layout">
                <!-- Gauche : Titre + sous-titre semaine complète -->
                <div class="team-header-title">
                  <h2
                    data-testid="global-planning-title"
                    class="text-[24px] font-extrabold text-on-surface tracking-tight leading-tight flex items-center gap-2"
                  >
                    <span class="material-symbols-outlined text-[24px] text-primary shrink-0" aria-hidden="true">
                      calendar_view_week
                    </span>
                    <span>Planning de l'équipe</span>
                  </h2>
                  <p
                    data-testid="global-planning-subtitle"
                    class="text-[16px] font-medium text-on-surface-variant mt-0.5 leading-snug"
                  >
                    {{ weekSubtitleLabel() }}
                  </p>
                </div>

                <!-- Centre : Bloc navigation semaine sur une ligne -->
                <div
                  data-testid="global-week-nav"
                  class="team-header-nav inline-flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-center gap-1.5 rounded-[14px] border border-outline-variant/45 bg-surface-container-low p-1 box-border"
                >
                  <button
                    type="button"
                    (click)="shiftWeek(-7)"
                    aria-label="Semaine précédente"
                    data-testid="btn-prev-week"
                    class="inline-flex w-12 h-12 min-w-[48px] min-h-[48px] shrink-0 items-center justify-center rounded-[10px] border border-outline-variant/50 bg-surface-container-lowest text-on-surface hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors cursor-pointer"
                  >
                    <span class="material-symbols-outlined text-[22px]" aria-hidden="true">chevron_left</span>
                  </button>

                  <span
                    data-testid="global-week-range-label"
                    class="flex-1 sm:flex-none min-w-[164px] px-2 text-center text-[18px] font-bold text-on-surface whitespace-nowrap"
                  >
                    {{ weekRangeLabel() }}
                  </span>

                  <button
                    type="button"
                    (click)="shiftWeek(7)"
                    aria-label="Semaine suivante"
                    data-testid="btn-next-week"
                    class="inline-flex w-12 h-12 min-w-[48px] min-h-[48px] shrink-0 items-center justify-center rounded-[10px] border border-outline-variant/50 bg-surface-container-lowest text-on-surface hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors cursor-pointer"
                  >
                    <span class="material-symbols-outlined text-[22px]" aria-hidden="true">chevron_right</span>
                  </button>

                  <button
                    type="button"
                    (click)="goToCurrentWeek()"
                    [disabled]="isCurrentWeek()"
                    data-testid="btn-today-week"
                    class="inline-flex min-h-[48px] h-12 items-center justify-center rounded-[10px] border border-outline-variant/60 bg-surface-container-lowest px-3.5 text-[16px] font-bold text-on-surface hover:bg-surface-container-high disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Aujourd'hui
                  </button>
                </div>

                <!-- Filtres métiers dynamiques (barre segmentée role="radiogroup") -->
                <div class="team-header-filters">
                  <div
                    role="radiogroup"
                    aria-label="Filtrer par métier"
                    data-testid="global-role-filters"
                    [style.--segments-count]="tradeFilterOptions().length"
                    [class.segmented-mobile-two-cols]="tradeFilterOptions().length >= 3"
                    class="segmented-filters-bar"
                  >
                    @for (opt of tradeFilterOptions(); track opt.key) {
                      <button
                        type="button"
                        role="radio"
                        [attr.aria-checked]="roleFilter() === opt.key"
                        (click)="setRoleFilter(opt.key)"
                        [attr.data-testid]="'filter-role-' + opt.key"
                        [class]="filterSegmentClass(opt.key)"
                      >
                        @if (roleFilter() === opt.key) {
                          <span class="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">check</span>
                        }
                        <span class="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">{{ opt.icon }}</span>
                        <span class="whitespace-nowrap" data-testid="filter-segment-label">{{ opt.label }}</span>
                        <span
                          [class]="
                            roleFilter() === opt.key
                              ? 'inline-flex min-w-[20px] h-5 items-center justify-center rounded-full px-1.5 text-[13px] font-extrabold bg-on-primary text-primary shrink-0'
                              : 'inline-flex min-w-[20px] h-5 items-center justify-center rounded-full px-1.5 text-[13px] font-extrabold bg-surface-container text-on-surface shrink-0'
                          "
                        >
                          {{ opt.count }}
                        </span>
                      </button>
                    }
                  </div>
                </div>

                <!-- Droite : Actions Direction (export PDF + planification) -->
                @if (isDirector()) {
                  <div class="team-header-action inline-flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      (click)="exportStaffHoursPdf()"
                      [disabled]="exportingStaffHoursPdf() || !isOnline()"
                      data-testid="btn-export-staff-hours-pdf"
                      aria-label="Exporter les heures du personnel en PDF pour la semaine affichée"
                      class="inline-flex min-h-[48px] h-12 items-center justify-center gap-1.5 rounded-[14px] border border-outline-variant/60 bg-surface-container-lowest px-4 text-[18px] font-bold text-on-surface hover:bg-surface-container-high disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span class="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">
                        {{ exportingStaffHoursPdf() ? 'hourglass_top' : 'picture_as_pdf' }}
                      </span>
                      <span class="hidden min-[800px]:inline whitespace-nowrap">
                        {{ exportingStaffHoursPdf() ? 'Génération...' : 'Exporter PDF' }}
                      </span>
                    </button>

                    <button
                      type="button"
                      (click)="openCreateShiftModal()"
                      data-testid="btn-open-create-shift"
                      class="inline-flex min-h-[48px] h-12 items-center justify-center gap-1.5 rounded-[14px] bg-primary hover:bg-primary-container px-4 text-[18px] font-bold text-on-primary shadow-[0_2px_10px_rgba(10,37,64,0.14)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span class="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">add</span>
                      <span class="hidden min-[800px]:inline whitespace-nowrap">Planifier un service</span>
                      <span class="min-[800px]:hidden whitespace-nowrap">Planifier</span>
                    </button>
                  </div>
                }
              </div>
            </div>

            <!-- Vue Mobile / Tablette (< 1024px) : liste verticale par JOUR, 0 scroll horizontal -->
            <div class="lg:hidden w-full space-y-4 box-border" data-testid="global-mobile-cards">
              @for (col of weekDays(); track col.dateKey) {
                <article
                  [attr.data-testid]="'mobile-day-card-' + col.dateKey"
                  class="w-full box-border rounded-2xl border border-outline-variant/35 bg-surface-container-lowest shadow-[0_2px_10px_rgba(10,37,64,0.06)] overflow-hidden"
                >
                  <header class="flex items-center justify-between gap-2 bg-surface-container-low px-4 py-3.5 border-b border-outline-variant/25">
                    <h3 class="text-[18px] font-extrabold text-on-surface capitalize">
                      {{ col.dayCardTitle }}
                    </h3>
                    <span class="text-[16px] font-semibold text-on-surface-variant">
                      {{ col.dayMonthShort }}
                    </span>
                  </header>

                  <div class="divide-y divide-outline-variant/20">
                    @for (emp of filteredEmployees(); track emp.id) {
                      <div class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div class="min-w-0">
                          <p class="text-[16px] font-bold text-on-surface break-words">
                            {{ emp.fullName }}
                          </p>
                          <p class="text-[16px] text-on-surface-variant">
                            {{ tradeLabel(emp.role) }}
                          </p>
                        </div>

                        <div class="flex flex-col gap-2 sm:items-end">
                          @if (shiftsForEmployeeDay(emp.id, col.dateKey).length === 0) {
                            <span
                              class="inline-flex items-center rounded-xl bg-surface-container-low px-3.5 py-2 text-[16px] italic text-on-surface-variant"
                            >
                              Repos
                            </span>
                          } @else {
                            @for (shift of shiftsForEmployeeDay(emp.id, col.dateKey); track shift.id) {
                              @if (isDirector()) {
                                <button
                                  type="button"
                                  (click)="openEditShiftModal(shift)"
                                  [attr.data-testid]="'mobile-shift-cell-' + shift.id"
                                  [class]="shiftCardClass(shift.statut) + ' w-full sm:w-auto text-left'"
                                >
                                  <ng-container *ngTemplateOutlet="mobileShiftCellContent; context: { $implicit: shift }" />
                                </button>
                              } @else {
                                <div
                                  [attr.data-testid]="'mobile-shift-cell-' + shift.id"
                                  [class]="shiftCardClass(shift.statut) + ' w-full sm:w-auto text-left cursor-default'"
                                >
                                  <ng-container *ngTemplateOutlet="mobileShiftCellContent; context: { $implicit: shift }" />
                                </div>
                              }
                            }
                          }
                        </div>
                      </div>
                    }
                  </div>
                </article>
              }
              <ng-template #mobileShiftCellContent let-shift>
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <span class="text-[16px] font-extrabold text-on-surface">
                    {{ shift.heureDebut }} - {{ shift.heureFin }}
                  </span>
                  <span [class]="compactStatusBadgeClass(shift.statut)">
                    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                      {{ statusIcon(shift.statut) }}
                    </span>
                    <span>{{ statusLabel(shift.statut) }}</span>
                  </span>
                </div>
              </ng-template>
            </div>

            <!-- Vue Bureau (>= 1024px) : CSS Grid moderne, fluide et sans scroll horizontal -->
            <div
              class="hidden lg:block w-full box-border rounded-2xl border border-outline-variant/35 bg-surface-container-lowest shadow-[0_2px_12px_rgba(10,37,64,0.05)] overflow-hidden"
              data-testid="global-desktop-grid"
            >
              <!-- En-tête CSS Grid -->
              <div
                class="planning-grid-desktop bg-surface-container-low border-b border-outline-variant/35"
                role="row"
              >
                <div class="p-4 font-extrabold text-[16px] text-on-surface flex items-center">
                  Employé
                </div>
                @for (col of weekDays(); track col.dateKey) {
                  <div
                    class="p-3 border-l border-outline-variant/25 flex flex-col items-center justify-center text-center min-w-0"
                  >
                    <span class="text-[16px] font-extrabold text-on-surface leading-tight">
                      {{ col.dayNameShort }}
                    </span>
                    <span class="text-[14px] font-semibold text-on-surface-variant mt-0.5">
                      {{ col.dayMonthShort }}
                    </span>
                  </div>
                }
              </div>

              <!-- Lignes Employés -->
              <div class="divide-y divide-outline-variant/25">
                @for (emp of filteredEmployees(); track emp.id) {
                  <div class="planning-grid-desktop items-stretch" role="row">
                    <!-- Nom de l'employé (passage sur 2 lignes autorisé sans élargir) -->
                    <div class="p-4 min-w-0 flex flex-col justify-center">
                      <span class="text-[16px] font-bold text-on-surface leading-snug break-words">
                        {{ emp.fullName }}
                      </span>
                      <span class="text-[15px] text-on-surface-variant mt-0.5 truncate">
                        {{ tradeLabel(emp.role) }}
                      </span>
                    </div>

                    <!-- Cellules des 7 jours -->
                    @for (col of weekDays(); track col.dateKey) {
                      <div class="p-2.5 border-l border-outline-variant/20 min-w-0 flex flex-col gap-2 justify-center">
                        @if (shiftsForEmployeeDay(emp.id, col.dateKey).length === 0) {
                          <div
                            class="w-full min-h-[64px] rounded-xl bg-surface-container-low/75 border border-dashed border-outline-variant/30 flex items-center justify-center px-2 py-2"
                          >
                            <span class="text-[16px] italic text-on-surface-variant">Repos</span>
                          </div>
                        } @else {
                          @for (shift of shiftsForEmployeeDay(emp.id, col.dateKey); track shift.id) {
                            @if (isDirector()) {
                              <button
                                type="button"
                                (click)="openEditShiftModal(shift)"
                                [attr.data-testid]="'global-shift-cell-' + shift.id"
                                [class]="shiftCardClass(shift.statut) + ' w-full min-w-0 text-left'"
                              >
                                <ng-container *ngTemplateOutlet="desktopShiftCellContent; context: { $implicit: shift }" />
                              </button>
                            } @else {
                              <div
                                [attr.data-testid]="'global-shift-cell-' + shift.id"
                                [class]="shiftCardClass(shift.statut) + ' w-full min-w-0 text-left cursor-default'"
                              >
                                <ng-container *ngTemplateOutlet="desktopShiftCellContent; context: { $implicit: shift }" />
                              </div>
                            }
                          }
                        }
                      </div>
                    }
                  </div>
                }
              </div>
              <ng-template #desktopShiftCellContent let-shift>
                <div class="text-[16px] font-extrabold text-on-surface leading-tight break-words">
                  {{ shift.heureDebut }} - {{ shift.heureFin }}
                </div>
                <div [class]="compactStatusBadgeClass(shift.statut) + ' mt-1.5'">
                  <span class="material-symbols-outlined text-[16px] shrink-0" aria-hidden="true">
                    {{ statusIcon(shift.statut) }}
                  </span>
                  <span class="break-words">{{ statusLabel(shift.statut) }}</span>
                </div>
              </ng-template>
            </div>
          </section>
        </div>
      }
    </div>

    <!-- MODALE 1 : Demander un remplacement (employé A) -->
    <app-modal-shell
      [isOpen]="selectedShiftForReplacement() !== null"
      title="Demander un remplacement"
      icon="person_add_disabled"
      testId="modal-request-replacement"
      (closed)="closeRequestReplacementModal()"
    >
      @if (selectedShiftForReplacement(); as shift) {
        <div modal-body class="space-y-4 text-[18px] text-slate-900">
          <div class="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p class="font-bold text-[#0A2540]">
              Service du {{ formatDateFr(shift.date) }} ({{ shift.heureDebut }} &ndash; {{ shift.heureFin }})
            </p>
          </div>

          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Choisir un collègue remplaçant</span>
            <select
              [(ngModel)]="replacementColleagueId"
              data-testid="select-replacement-colleague"
              class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-white px-4 text-[18px] text-slate-900"
            >
              <option value="">-- Sélectionnez un collègue --</option>
              @for (col of colleagues(); track col.id) {
                <option [value]="col.id">{{ col.fullName }} ({{ tradeLabel(col.role) }})</option>
              }
            </select>
          </label>

          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Motif de votre absence (obligatoire)</span>
            <textarea
              [(ngModel)]="replacementMotif"
              rows="3"
              placeholder="Expliquez brièvement pourquoi vous ne pouvez pas assurer ce service..."
              data-testid="input-replacement-motif"
              class="w-full rounded-xl border border-slate-300 px-4 py-3 text-[18px] text-slate-900"
            ></textarea>
          </label>

          @if (modalError()) {
            <p role="alert" class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 font-bold text-rose-950">
              {{ modalError() }}
            </p>
          }
        </div>
      }
      <div modal-footer class="w-full flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          (click)="closeRequestReplacementModal()"
          class="inline-flex min-h-[64px] items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-[18px] font-bold text-slate-900 cursor-pointer"
        >
          Annuler
        </button>
        <button
          type="button"
          (click)="submitReplacementRequest()"
          [disabled]="shiftsService.saving()"
          data-testid="btn-submit-replacement-request"
          class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#0A2540] hover:bg-[#13385c] px-6 py-3 text-[18px] font-bold text-white cursor-pointer"
        >
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">send</span>
          <span>Envoyer la demande</span>
        </button>
      </div>
    </app-modal-shell>

    <!-- MODALE 2 : Accepter / Refuser un remplacement (collègue B) -->
    <app-modal-shell
      [isOpen]="selectedColleagueRequest() !== null"
      title="Accepter ou refuser un remplacement"
      icon="thumbs_up_down"
      testId="modal-colleague-replacement"
      (closed)="closeColleagueModal()"
    >
      @if (selectedColleagueRequest(); as req) {
        <div modal-body class="space-y-4 text-[18px] text-slate-900">
          <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
            <p><strong>Demandeur :</strong> {{ req.demandeur?.fullName }}</p>
            <p><strong>Date :</strong> {{ formatDateFr(req.shift?.date || '') }}</p>
            <p><strong>Horaires :</strong> {{ req.shift?.heureDebut }} &ndash; {{ req.shift?.heureFin }}</p>
            <p><strong>Motif :</strong> {{ req.motif }}</p>
          </div>

          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Motif si vous refusez (obligatoire en cas de refus)</span>
            <textarea
              [(ngModel)]="colleagueRefuseMotif"
              rows="3"
              placeholder="Indiquez la raison si vous ne pouvez pas remplacer..."
              data-testid="input-colleague-refuse-motif"
              class="w-full rounded-xl border border-slate-300 px-4 py-3 text-[18px] text-slate-900"
            ></textarea>
          </label>

          @if (modalError()) {
            <p role="alert" class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 font-bold text-rose-950">
              {{ modalError() }}
            </p>
          }
        </div>
      }
      <div modal-footer class="w-full flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          (click)="submitColleagueRefuse()"
          [disabled]="shiftsService.saving()"
          data-testid="btn-colleague-refuse"
          class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-rose-800 bg-white px-6 py-3 text-[18px] font-bold text-rose-900 cursor-pointer"
        >
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">cancel</span>
          <span>Refuser</span>
        </button>
        <button
          type="button"
          (click)="submitColleagueAccept()"
          [disabled]="shiftsService.saving()"
          data-testid="btn-colleague-accept"
          class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 px-6 py-3 text-[18px] font-bold text-white cursor-pointer"
        >
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">check_circle</span>
          <span>Accepter de remplacer</span>
        </button>
      </div>
    </app-modal-shell>

    <!-- MODALE 3 : Valider un remplacement (Direction) -->
    <app-modal-shell
      [isOpen]="selectedDirectionRequest() !== null"
      title="Valider un remplacement"
      icon="fact_check"
      testId="modal-direction-validate"
      (closed)="closeDirectionValidateModal()"
    >
      @if (selectedDirectionRequest(); as req) {
        <div modal-body class="space-y-4 text-[18px] text-slate-900">
          <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
            <p><strong>Employé demandeur :</strong> {{ req.demandeur?.fullName }}</p>
            <p><strong>Collègue remplaçant :</strong> {{ req.remplacant?.fullName }}</p>
            <p><strong>Date :</strong> {{ formatDateFr(req.shift?.date || '') }}</p>
            <p><strong>Horaires :</strong> {{ req.shift?.heureDebut }} &ndash; {{ req.shift?.heureFin }}</p>
            <p><strong>Motif :</strong> {{ req.motif }}</p>
          </div>

          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Motif si vous refusez (obligatoire pour refuser)</span>
            <textarea
              [(ngModel)]="directionRejectMotif"
              rows="3"
              placeholder="Indiquez la raison si vous refusez ce remplacement..."
              data-testid="input-direction-reject-motif"
              class="w-full rounded-xl border border-slate-300 px-4 py-3 text-[18px] text-slate-900"
            ></textarea>
          </label>

          @if (modalError()) {
            <p role="alert" class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 font-bold text-rose-950">
              {{ modalError() }}
            </p>
          }
        </div>
      }
      <div modal-footer class="w-full flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          (click)="submitDirectionReject()"
          [disabled]="shiftsService.saving()"
          data-testid="btn-direction-reject"
          class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-rose-800 bg-white px-6 py-3 text-[18px] font-bold text-rose-900 cursor-pointer"
        >
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">cancel</span>
          <span>Refuser</span>
        </button>
        <button
          type="button"
          (click)="submitDirectionApprove()"
          [disabled]="shiftsService.saving()"
          data-testid="btn-direction-approve"
          class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 px-6 py-3 text-[18px] font-bold text-white cursor-pointer"
        >
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">check_circle</span>
          <span>Approuver</span>
        </button>
      </div>
    </app-modal-shell>

    <!-- MODALE 4 : Planifier ou modifier un service (Direction) -->
    <app-modal-shell
      [isOpen]="isShiftFormOpen()"
      [title]="editingShift() ? 'Modifier le service' : 'Planifier un service'"
      icon="calendar_add_on"
      testId="modal-shift-form"
      (closed)="closeShiftFormModal()"
    >
      <div modal-body class="space-y-4 text-[18px] text-slate-900">
        @if (!editingShift()) {
          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Employé</span>
            <select
              [(ngModel)]="formEmployeeId"
              (ngModelChange)="onEmployeeChanged($event)"
              data-testid="shift-form-employee"
              class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-white px-4 text-[18px] text-slate-900"
            >
              <option value="">-- Sélectionnez un employé --</option>
              @for (emp of employees(); track emp.id) {
                <option [value]="emp.id">{{ emp.fullName }} ({{ tradeLabel(emp.role) }})</option>
              }
            </select>
          </label>
        } @else {
          <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 font-bold text-[#0A2540]">
            {{ editingShift()!.employee?.fullName }} &bull; {{ statusLabel(editingShift()!.statut) }}
          </div>
        }

        <label class="block space-y-2">
          <span class="block font-bold text-[#0A2540]">Horaire type (pré-remplissage modulable)</span>
          <select
            [(ngModel)]="formTemplateId"
            (ngModelChange)="applyTemplate($event)"
            data-testid="shift-form-template"
            class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-white px-4 text-[18px] text-slate-900"
          >
            <option value="">Horaire personnalisé</option>
            @for (tpl of templates(); track tpl.id) {
              <option [value]="tpl.id">
                {{ tradeLabel(tpl.role) }} &ndash; {{ tpl.nom }} ({{ tpl.heureDebut }}–{{ tpl.heureFin }})
              </option>
            }
          </select>
        </label>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Date</span>
            <input
              type="date"
              [(ngModel)]="formDate"
              data-testid="shift-form-date"
              class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-white px-4 text-[18px] text-slate-900"
            />
          </label>
          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Début (HH:MM)</span>
            <input
              type="text"
              [(ngModel)]="formStart"
              placeholder="08:00"
              data-testid="shift-form-start"
              class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-white px-4 text-[18px] text-slate-900"
            />
          </label>
          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Fin (HH:MM)</span>
            <input
              type="text"
              [(ngModel)]="formEnd"
              placeholder="16:00"
              data-testid="shift-form-end"
              class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-white px-4 text-[18px] text-slate-900"
            />
          </label>
        </div>

        <label class="block space-y-2">
          <span class="block font-bold text-[#0A2540]">Notes (optionnel)</span>
          <input
            type="text"
            [(ngModel)]="formNotes"
            placeholder="Ex : Renfort service du soir"
            data-testid="shift-form-notes"
            class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-white px-4 text-[18px] text-slate-900"
          />
        </label>

        @if (modalError()) {
          <p role="alert" class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 font-bold text-rose-950">
            {{ modalError() }}
          </p>
        }
      </div>

      <div modal-footer class="w-full flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          @if (editingShift(); as shift) {
            <button
              type="button"
              (click)="markEditingShiftAbsent()"
              [disabled]="shiftsService.saving() || shift.statut !== 'PLANIFIE'"
              data-testid="btn-shift-mark-absent"
              class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-amber-800 bg-white px-5 py-3 text-[18px] font-bold text-amber-950 disabled:opacity-50 cursor-pointer"
            >
              <span class="material-symbols-outlined text-[22px]" aria-hidden="true">person_off</span>
              <span>Marquer absent</span>
            </button>
            <button
              type="button"
              (click)="deleteEditingShift()"
              [disabled]="shiftsService.saving()"
              data-testid="btn-shift-delete"
              class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-rose-800 bg-white px-5 py-3 text-[18px] font-bold text-rose-900 cursor-pointer"
            >
              <span class="material-symbols-outlined text-[22px]" aria-hidden="true">delete</span>
              <span>Annuler ce service</span>
            </button>
          }
        </div>
        <div class="flex flex-wrap items-center gap-3 ml-auto">
          <button
            type="button"
            (click)="closeShiftFormModal()"
            class="inline-flex min-h-[64px] items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-[18px] font-bold text-slate-900 cursor-pointer"
          >
            Fermer
          </button>
          <button
            type="button"
            (click)="submitShiftForm()"
            [disabled]="shiftsService.saving()"
            data-testid="btn-shift-form-save"
            class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#0A2540] hover:bg-[#13385c] px-6 py-3 text-[18px] font-bold text-white cursor-pointer"
          >
            <span class="material-symbols-outlined text-[22px]" aria-hidden="true">save</span>
            <span>Enregistrer</span>
          </button>
        </div>
      </div>
    </app-modal-shell>
  `,
})
export class PlanningPersonnelPageComponent implements OnInit {
  private readonly authService = inject(AuthService, { optional: true });
  private readonly networkService = inject(NetworkService, { optional: true });
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly shiftsService = inject(ShiftsService);

  readonly isDirector = computed(() => this.authService?.isDirector() ?? false);
  readonly canViewTeamPlanning = computed(
    () => this.isDirector() || canViewTeamPlanning(this.authService?.currentUser()),
  );
  readonly isOnline = computed(() => this.networkService?.isOnline() ?? true);

  readonly activeTab = signal<'my' | 'global'>('my');
  readonly weekStartKey = signal<string>(getWeekStartMondayKey(getDakarDateKey()));
  readonly roleFilter = signal<string>('TOUS');
  readonly employeeFilterId = signal<string | null>(null);

  readonly templates = this.shiftsService.templates;
  readonly employees = this.shiftsService.employees;
  readonly colleagues = this.shiftsService.colleagues;
  readonly notifications = this.shiftsService.shiftNotifications;
  readonly pendingDirection = this.shiftsService.pendingDirectionRequests;
  readonly exportingStaffHoursPdf = this.shiftsService.exportingStaffHoursPdf;
  readonly staffHoursExportError = this.shiftsService.staffHoursExportError;

  readonly myShifts = computed(() => this.shiftsService.myShiftsData()?.shifts ?? []);
  readonly outgoingRequests = computed(
    () => this.shiftsService.myShiftsData()?.outgoingRequests ?? [],
  );
  readonly pendingColleagueRequests = computed(() =>
    (this.shiftsService.myShiftsData()?.incomingRequests ?? []).filter(
      (r) => r.statut === 'EN_ATTENTE_COLLEGUE',
    ),
  );
  readonly globalShifts = computed(() => this.shiftsService.globalShiftsData()?.shifts ?? []);

  readonly weekDays = computed<DayColumn[]>(() => {
    const start = this.weekStartKey();
    const cols: DayColumn[] = [];
    for (let i = 0; i < 7; i += 1) {
      const dateKey = addDaysToDateKey(start, i);
      const dt = new Date(`${dateKey}T12:00:00.000Z`);
      const dayNameShort = SHORT_WEEKDAYS_FR[dt.getUTCDay()] || 'Jour';
      const dayNum = String(dt.getUTCDate()).padStart(2, '0');
      const monthNum = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const dayMonthShort = `${dayNum}/${monthNum}`;
      const shortLabel = `${dayNameShort} ${dayMonthShort}`;
      cols.push({
        dateKey,
        label: this.formatDateFr(dateKey),
        shortLabel,
        dayNameShort,
        dayMonthShort,
        dayCardTitle: this.formatDateFr(dateKey),
      });
    }
    return cols;
  });

  readonly weekRangeLabel = computed<string>(() =>
    this.formatWeekRangeLabel(this.weekStartKey(), Number(getDakarDateKey().slice(0, 4))),
  );

  readonly weekSubtitleLabel = computed<string>(() =>
    this.formatWeekSubtitle(this.weekStartKey()),
  );

  readonly isCurrentWeek = computed<boolean>(
    () => this.weekStartKey() === getWeekStartMondayKey(getDakarDateKey()),
  );

  readonly tradeFilterOptions = computed<TradeFilterOption[]>(() =>
    this.buildTradeFilterOptions(this.employees()),
  );

  buildTradeFilterOptions(list: ShiftEmployeeSummaryDto[]): TradeFilterOption[] {
    const counts = new Map<string, number>();
    for (const emp of list) {
      const normalized = String(normalizeLegacyRole(emp.role || '')).toUpperCase();
      const key = normalized === 'CUISINE' ? 'CUISINIER' : normalized;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    const sortedKeys = Array.from(counts.keys()).sort((a, b) => {
      const ordA = TRADE_OPTION_META[a]?.order ?? 99;
      const ordB = TRADE_OPTION_META[b]?.order ?? 99;
      if (ordA !== ordB) return ordA - ordB;
      return a.localeCompare(b);
    });

    const options: TradeFilterOption[] = [
      { key: 'TOUS', label: 'Tous', icon: 'groups', count: list.length },
    ];
    for (const key of sortedKeys) {
      const meta = TRADE_OPTION_META[key] ?? {
        label: this.tradeLabel(key),
        icon: 'badge',
        order: 99,
      };
      options.push({
        key,
        label: meta.label,
        icon: meta.icon,
        count: counts.get(key) ?? 0,
      });
    }
    return options;
  }

  formatWeekRangeLabel(
    startDateKey: string,
    referenceYear: number = Number(getDakarDateKey().slice(0, 4)),
  ): string {
    const endDateKey = addDaysToDateKey(startDateKey, 6);
    const startDt = new Date(`${startDateKey}T12:00:00.000Z`);
    const endDt = new Date(`${endDateKey}T12:00:00.000Z`);
    const sDay = String(startDt.getUTCDate());
    const eDay = String(endDt.getUTCDate());
    const sMonth = CAPITALIZED_MONTHS_SHORT_FR[startDt.getUTCMonth()] || '';
    const eMonth = CAPITALIZED_MONTHS_SHORT_FR[endDt.getUTCMonth()] || '';
    const sYear = startDt.getUTCFullYear();
    const eYear = endDt.getUTCFullYear();

    if (sYear === referenceYear && eYear === referenceYear) {
      return `${sDay} ${sMonth} au ${eDay} ${eMonth}`;
    }
    if (sYear !== eYear) {
      return `${sDay} ${sMonth} ${sYear} au ${eDay} ${eMonth} ${eYear}`;
    }
    return `${sDay} ${sMonth} au ${eDay} ${eMonth} ${eYear}`;
  }

  formatWeekSubtitle(startDateKey: string): string {
    const endDateKey = addDaysToDateKey(startDateKey, 6);
    const startDt = new Date(`${startDateKey}T12:00:00.000Z`);
    const endDt = new Date(`${endDateKey}T12:00:00.000Z`);
    const sDay = String(startDt.getUTCDate());
    const eDay = String(endDt.getUTCDate());
    const sMonth = MONTHS_FULL_FR[startDt.getUTCMonth()] || '';
    const eMonth = MONTHS_FULL_FR[endDt.getUTCMonth()] || '';
    const sYear = startDt.getUTCFullYear();
    const eYear = endDt.getUTCFullYear();
    if (sYear === eYear) {
      return `Semaine du ${sDay} ${sMonth} au ${eDay} ${eMonth} ${eYear}`;
    }
    return `Semaine du ${sDay} ${sMonth} ${sYear} au ${eDay} ${eMonth} ${eYear}`;
  }

  readonly filteredEmployees = computed(() => {
    const role = this.roleFilter();
    const empId = this.employeeFilterId();
    const all = this.employees();
    let byRole = all;
    if (role === 'CUISINIER') {
      byRole = all.filter((e) => {
        const norm = String(normalizeLegacyRole(e.role)).toUpperCase();
        return norm === 'CUISINIER' || norm === 'CUISINE';
      });
    } else if (role !== 'TOUS') {
      byRole = all.filter((e) => String(e.role).toUpperCase() === role);
    }
    if (empId && byRole.some((e) => e.id === empId)) {
      return byRole.filter((e) => e.id === empId);
    }
    return byRole;
  });

  // États des modales
  readonly modalError = signal<string | null>(null);
  readonly selectedShiftForReplacement = signal<WorkShiftDto | null>(null);
  replacementColleagueId = '';
  replacementMotif = '';

  readonly selectedColleagueRequest = signal<ShiftReplacementRequestDto | null>(null);
  colleagueRefuseMotif = '';

  readonly selectedDirectionRequest = signal<ShiftReplacementRequestDto | null>(null);
  directionRejectMotif = '';

  readonly isShiftFormOpen = signal<boolean>(false);
  readonly editingShift = signal<WorkShiftDto | null>(null);
  formEmployeeId = '';
  formTemplateId = '';
  formDate = getDakarDateKey();
  formStart = '08:00';
  formEnd = '16:00';
  formNotes = '';

  ngOnInit(): void {
    const params = this.route?.snapshot?.queryParamMap;
    const dateParam = params?.get('date');
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      this.weekStartKey.set(getWeekStartMondayKey(dateParam));
    }
    const roleParam = params?.get('role')?.toUpperCase();
    if (
      roleParam &&
      [
        'TOUS',
        'CUISINIER',
        'CUISINE',
        'HOUSEKEEPING',
        'MAINTENANCE',
        'RECEPTION',
        'RESTAURANT',
        'SERVEUR',
      ].includes(roleParam)
    ) {
      this.roleFilter.set(roleParam === 'CUISINE' ? 'CUISINIER' : roleParam);
    }
    const empParam = params?.get('employe');
    if (empParam) {
      this.employeeFilterId.set(empParam);
    }

    if (this.canViewTeamPlanning()) {
      this.activeTab.set('global');
    }
    void this.loadInitialData();
  }

  private async loadInitialData(): Promise<void> {
    await Promise.all([
      this.shiftsService.loadTemplates(),
      this.shiftsService.loadNotifications(),
      this.shiftsService.loadMyShifts(),
      this.shiftsService.loadColleagues(),
    ]);
    if (this.canViewTeamPlanning()) {
      await this.refreshGlobalView();
    }
  }

  setTab(tab: 'my' | 'global'): void {
    this.activeTab.set(tab);
    if (tab === 'my') {
      void this.refreshMyView();
    } else if (this.canViewTeamPlanning()) {
      void this.refreshGlobalView();
    }
  }

  async refreshMyView(): Promise<void> {
    await Promise.all([
      this.shiftsService.loadMyShifts(),
      this.shiftsService.loadColleagues(),
      this.shiftsService.loadNotifications(),
    ]);
  }

  async refreshGlobalView(): Promise<void> {
    const tasks: Promise<unknown>[] = [
      this.shiftsService.loadEmployees(),
      this.loadWeekGlobalShifts(),
    ];
    if (this.isDirector()) {
      tasks.push(this.shiftsService.loadPendingDirectionRequests());
    }
    await Promise.all(tasks);
  }

  async loadWeekGlobalShifts(): Promise<void> {
    const from = this.weekStartKey();
    const to = addDaysToDateKey(from, 6);
    await this.shiftsService.loadGlobalShifts(from, to, this.roleFilter());
  }

  shiftWeek(deltaDays: number): void {
    this.weekStartKey.set(addDaysToDateKey(this.weekStartKey(), deltaDays));
    void this.loadWeekGlobalShifts();
  }

  goToCurrentWeek(): void {
    const target = getWeekStartMondayKey(getDakarDateKey());
    if (this.weekStartKey() === target) return;
    this.weekStartKey.set(target);
    void this.loadWeekGlobalShifts();
  }

  /** Export PDF des heures du personnel pour la semaine affichée (Direction uniquement). */
  exportStaffHoursPdf(): void {
    if (!this.isDirector() || this.exportingStaffHoursPdf()) return;
    const from = this.weekStartKey();
    const to = addDaysToDateKey(from, 6);
    void this.shiftsService.downloadStaffHoursPdf(from, to);
  }

  setRoleFilter(role: string): void {
    this.employeeFilterId.set(null);
    this.roleFilter.set(role);
    void this.loadWeekGlobalShifts();
  }

  filterSegmentClass(role: string): string {
    const active = this.roleFilter() === role;
    return active
      ? 'segment-pill-btn bg-primary text-on-primary border border-primary shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1'
      : 'segment-pill-btn bg-surface-container-lowest text-on-surface border border-outline-variant hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1';
  }

  shiftsForEmployee(employeeId: string): WorkShiftDto[] {
    return this.globalShifts().filter((s) => s.employeeId === employeeId);
  }

  shiftsForEmployeeDay(employeeId: string, dateKey: string): WorkShiftDto[] {
    return this.globalShifts().filter(
      (s) => s.employeeId === employeeId && s.date === dateKey,
    );
  }

  formatDateFr(dateKey: string): string {
    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
    const dt = new Date(`${dateKey}T12:00:00.000Z`);
    return dt.toLocaleDateString('fr-FR', {
      timeZone: 'Africa/Dakar',
      weekday: 'long',
      day: '2-digit',
      month: 'long',
    });
  }

  tradeLabel(role: string): string {
    const upper = String(role || '').toUpperCase();
    return PLANNING_TRADE_LABELS[upper] || role;
  }

  statusLabel(statut: WorkShiftStatus): string {
    return WORK_SHIFT_STATUS_LABELS[statut] || statut;
  }

  statusIcon(statut: WorkShiftStatus): string {
    switch (statut) {
      case 'PLANIFIE':
        return 'check_circle';
      case 'EN_COURS':
        return 'play_circle';
      case 'TERMINE':
        return 'task_alt';
      case 'ABSENT':
        return 'person_off';
      case 'REMPLACE':
        return 'swap_horiz';
      default:
        return 'info';
    }
  }

  shiftCardClass(statut: WorkShiftStatus): string {
    const base =
      'rounded-xl border p-2.5 shadow-[0_2px_8px_rgba(10,37,64,0.06)] transition-all hover:shadow-md cursor-pointer';
    switch (statut) {
      case 'PLANIFIE':
        return `${base} bg-emerald-50 border-emerald-200 hover:bg-emerald-100/70`;
      case 'EN_COURS':
        return `${base} bg-sky-50 border-sky-200 hover:bg-sky-100/70`;
      case 'ABSENT':
        return `${base} bg-rose-50 border-rose-200 hover:bg-rose-100/70`;
      case 'REMPLACE':
        return `${base} bg-amber-50 border-amber-200 hover:bg-amber-100/70`;
      case 'TERMINE':
      default:
        return `${base} bg-surface-container-low border-outline-variant/40 hover:bg-surface-container-high`;
    }
  }

  compactStatusBadgeClass(statut: WorkShiftStatus): string {
    const base =
      'inline-flex max-w-full min-w-0 flex-wrap items-center gap-1 rounded-full px-2 py-0.5 text-[16px] font-semibold leading-snug';
    switch (statut) {
      case 'PLANIFIE':
        return `${base} bg-emerald-100 text-emerald-950`;
      case 'EN_COURS':
        return `${base} bg-sky-100 text-sky-950`;
      case 'TERMINE':
        return `${base} bg-surface-container-high text-on-surface`;
      case 'ABSENT':
        return `${base} bg-rose-100 text-rose-950`;
      case 'REMPLACE':
        return `${base} bg-amber-100 text-amber-950`;
      default:
        return `${base} bg-surface-container-low text-on-surface`;
    }
  }

  statusBadgeClass(statut: WorkShiftStatus): string {
    const base =
      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[18px] font-bold';
    switch (statut) {
      case 'PLANIFIE':
        return `${base} border-emerald-400 bg-emerald-100 text-emerald-950`;
      case 'EN_COURS':
        return `${base} border-sky-400 bg-sky-100 text-sky-950`;
      case 'TERMINE':
        return `${base} border-slate-400 bg-slate-200 text-slate-900`;
      case 'ABSENT':
        return `${base} border-rose-400 bg-rose-100 text-rose-950`;
      case 'REMPLACE':
        return `${base} border-amber-400 bg-amber-100 text-amber-950`;
      default:
        return `${base} border-slate-300 bg-slate-100 text-slate-900`;
    }
  }

  replacementLabel(statut: ShiftReplacementRequestDto['statut']): string {
    return SHIFT_REPLACEMENT_STATUS_LABELS[statut] || statut;
  }

  replacementIcon(statut: ShiftReplacementRequestDto['statut']): string {
    switch (statut) {
      case 'EN_ATTENTE_COLLEGUE':
        return 'hourglass_empty';
      case 'EN_ATTENTE_DIRECTION':
        return 'pending_actions';
      case 'APPROUVE':
        return 'verified';
      case 'REFUSE':
        return 'cancel';
      default:
        return 'info';
    }
  }

  latestRequestForShift(shift: WorkShiftDto): ShiftReplacementRequestDto | null {
    const list = shift.replacementRequests || [];
    return list.length > 0 ? list[0] : null;
  }

  canRequestReplacement(shift: WorkShiftDto): boolean {
    if (shift.statut !== 'PLANIFIE') return false;
    if (shift.date < getDakarDateKey()) return false;
    const req = this.latestRequestForShift(shift);
    if (
      req &&
      (req.statut === 'EN_ATTENTE_COLLEGUE' || req.statut === 'EN_ATTENTE_DIRECTION')
    ) {
      return false;
    }
    return true;
  }

  // --- Modale 1 : Demande de remplacement ---
  openRequestReplacementModal(shift: WorkShiftDto): void {
    this.modalError.set(null);
    this.replacementColleagueId = this.colleagues()[0]?.id || '';
    this.replacementMotif = '';
    this.selectedShiftForReplacement.set(shift);
  }

  closeRequestReplacementModal(): void {
    this.selectedShiftForReplacement.set(null);
    this.modalError.set(null);
  }

  async submitReplacementRequest(): Promise<void> {
    const shift = this.selectedShiftForReplacement();
    if (!shift) return;
    if (!this.replacementColleagueId) {
      this.modalError.set('Veuillez choisir un collègue remplaçant.');
      return;
    }
    if (this.replacementMotif.trim().length < 3) {
      this.modalError.set('Veuillez saisir un motif d’au moins 3 caractères.');
      return;
    }
    const ok = await this.shiftsService.requestReplacement(
      shift.id,
      this.replacementColleagueId,
      this.replacementMotif.trim(),
    );
    if (ok) {
      this.closeRequestReplacementModal();
      await this.refreshMyView();
    } else {
      this.modalError.set(this.shiftsService.errorMessage());
    }
  }

  // --- Modale 2 : Réponse du collègue ---
  openColleagueModal(req: ShiftReplacementRequestDto): void {
    this.modalError.set(null);
    this.colleagueRefuseMotif = '';
    this.selectedColleagueRequest.set(req);
  }

  closeColleagueModal(): void {
    this.selectedColleagueRequest.set(null);
    this.modalError.set(null);
  }

  async submitColleagueAccept(): Promise<void> {
    const req = this.selectedColleagueRequest();
    if (!req) return;
    const ok = await this.shiftsService.acceptReplacement(req.id);
    if (ok) {
      this.closeColleagueModal();
      await this.refreshMyView();
    } else {
      this.modalError.set(this.shiftsService.errorMessage());
    }
  }

  async submitColleagueRefuse(): Promise<void> {
    const req = this.selectedColleagueRequest();
    if (!req) return;
    if (this.colleagueRefuseMotif.trim().length < 3) {
      this.modalError.set('Veuillez indiquer le motif de votre refus.');
      return;
    }
    const ok = await this.shiftsService.refuseReplacement(
      req.id,
      this.colleagueRefuseMotif.trim(),
    );
    if (ok) {
      this.closeColleagueModal();
      await this.refreshMyView();
    } else {
      this.modalError.set(this.shiftsService.errorMessage());
    }
  }

  // --- Modale 3 : Validation Direction ---
  openDirectionValidateModal(req: ShiftReplacementRequestDto): void {
    this.modalError.set(null);
    this.directionRejectMotif = '';
    this.selectedDirectionRequest.set(req);
  }

  closeDirectionValidateModal(): void {
    this.selectedDirectionRequest.set(null);
    this.modalError.set(null);
  }

  async submitDirectionApprove(): Promise<void> {
    const req = this.selectedDirectionRequest();
    if (!req) return;
    const ok = await this.shiftsService.approveReplacement(req.id);
    if (ok) {
      this.closeDirectionValidateModal();
      await this.refreshGlobalView();
    } else {
      this.modalError.set(this.shiftsService.errorMessage());
    }
  }

  async submitDirectionReject(): Promise<void> {
    const req = this.selectedDirectionRequest();
    if (!req) return;
    if (this.directionRejectMotif.trim().length < 3) {
      this.modalError.set('Veuillez saisir un motif de refus.');
      return;
    }
    const ok = await this.shiftsService.rejectReplacement(
      req.id,
      this.directionRejectMotif.trim(),
    );
    if (ok) {
      this.closeDirectionValidateModal();
      await this.refreshGlobalView();
    } else {
      this.modalError.set(this.shiftsService.errorMessage());
    }
  }

  // --- Modale 4 : Planifier / Modifier un shift (Direction) ---
  openCreateShiftModal(): void {
    if (!this.isDirector()) return;
    this.modalError.set(null);
    this.editingShift.set(null);
    const defaultEmp = this.filteredEmployees()[0] || this.employees()[0];
    this.formEmployeeId = defaultEmp?.id || '';
    this.formTemplateId = '';
    this.formDate = getDakarDateKey();
    this.formStart = '08:00';
    this.formEnd = '16:00';
    this.formNotes = '';
    this.onEmployeeChanged(this.formEmployeeId);
    this.isShiftFormOpen.set(true);
  }

  openEditShiftModal(shift: WorkShiftDto): void {
    if (!this.isDirector()) return;
    this.modalError.set(null);
    this.editingShift.set(shift);
    this.formEmployeeId = shift.employeeId;
    this.formTemplateId = shift.templateId || '';
    this.formDate = shift.date;
    this.formStart = shift.heureDebut;
    this.formEnd = shift.heureFin;
    this.formNotes = shift.notes || '';
    this.isShiftFormOpen.set(true);
  }

  closeShiftFormModal(): void {
    this.isShiftFormOpen.set(false);
    this.editingShift.set(null);
    this.modalError.set(null);
  }

  onEmployeeChanged(employeeId: string): void {
    const emp = this.employees().find((e: ShiftEmployeeSummaryDto) => e.id === employeeId);
    if (!emp) return;
    const empRole = String(normalizeLegacyRole(emp.role)).toUpperCase();
    const matchingTpl = this.templates().find(
      (t: ShiftTemplateDto) =>
        t.role === empRole || (empRole === 'CUISINE' && t.role === 'CUISINIER'),
    );
    if (matchingTpl) {
      this.formTemplateId = matchingTpl.id;
      this.formStart = matchingTpl.heureDebut;
      this.formEnd = matchingTpl.heureFin;
    }
  }

  applyTemplate(templateId: string): void {
    const tpl = this.templates().find((t) => t.id === templateId);
    if (tpl) {
      this.formStart = tpl.heureDebut;
      this.formEnd = tpl.heureFin;
    }
  }

  async submitShiftForm(): Promise<void> {
    this.modalError.set(null);
    const editing = this.editingShift();
    if (editing) {
      const ok = await this.shiftsService.updateShift(editing.id, {
        date: this.formDate,
        templateId: this.formTemplateId || null,
        heureDebut: this.formStart,
        heureFin: this.formEnd,
        notes: this.formNotes || undefined,
      });
      if (ok) {
        this.closeShiftFormModal();
        await this.refreshGlobalView();
      } else {
        this.modalError.set(this.shiftsService.errorMessage());
      }
      return;
    }

    if (!this.formEmployeeId) {
      this.modalError.set('Veuillez sélectionner un employé.');
      return;
    }
    const ok = await this.shiftsService.createShift({
      employeeId: this.formEmployeeId,
      date: this.formDate,
      templateId: this.formTemplateId || undefined,
      heureDebut: this.formStart,
      heureFin: this.formEnd,
      notes: this.formNotes || undefined,
    });
    if (ok) {
      this.closeShiftFormModal();
      await this.refreshGlobalView();
    } else {
      this.modalError.set(this.shiftsService.errorMessage());
    }
  }

  async markEditingShiftAbsent(): Promise<void> {
    const shift = this.editingShift();
    if (!shift) return;
    const ok = await this.shiftsService.markAbsent(shift.id);
    if (ok) {
      this.closeShiftFormModal();
      await this.refreshGlobalView();
    } else {
      this.modalError.set(this.shiftsService.errorMessage());
    }
  }

  async deleteEditingShift(): Promise<void> {
    const shift = this.editingShift();
    if (!shift) return;
    const ok = await this.shiftsService.deleteShift(shift.id);
    if (ok) {
      this.closeShiftFormModal();
      await this.refreshGlobalView();
    } else {
      this.modalError.set(this.shiftsService.errorMessage());
    }
  }
}
