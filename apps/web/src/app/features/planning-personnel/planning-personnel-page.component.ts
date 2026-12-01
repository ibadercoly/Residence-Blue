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
}

@Component({
  selector: 'app-planning-personnel-page',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full max-w-full overflow-x-hidden' },
  template: `
    <div
      data-testid="planning-personnel-page"
      class="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-6 font-['Manrope'] text-[18px] text-slate-900"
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

          @if (isDirector()) {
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

      <!-- ONGLET 2 : PLANNING GLOBAL (Direction uniquement) -->
      @if (activeTab() === 'global' && isDirector()) {
        <div class="space-y-6" data-testid="section-planning-global">
          <!-- Demandes en attente Direction -->
          @if (pendingDirection().length > 0) {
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

          <!-- Barre de contrôle hebdomadaire -->
          <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div class="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <!-- Navigation semaine -->
              <div class="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  (click)="shiftWeek(-7)"
                  data-testid="btn-prev-week"
                  class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-[18px] font-bold text-[#0A2540] hover:bg-slate-50 cursor-pointer"
                >
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">chevron_left</span>
                  <span>Semaine préc.</span>
                </button>
                <span class="text-[18px] font-extrabold text-[#0A2540] px-2">
                  Semaine du {{ weekStartKey() }}
                </span>
                <button
                  type="button"
                  (click)="shiftWeek(7)"
                  data-testid="btn-next-week"
                  class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-[18px] font-bold text-[#0A2540] hover:bg-slate-50 cursor-pointer"
                >
                  <span>Semaine suiv.</span>
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">chevron_right</span>
                </button>
              </div>

              <!-- Filtre par rôle et création -->
              <div class="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  (click)="setRoleFilter('TOUS')"
                  data-testid="filter-role-TOUS"
                  [class]="filterButtonClass('TOUS')"
                >
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">groups</span>
                  <span>Tous</span>
                </button>
                <button
                  type="button"
                  (click)="setRoleFilter('CUISINIER')"
                  data-testid="filter-role-CUISINIER"
                  [class]="filterButtonClass('CUISINIER')"
                >
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">restaurant</span>
                  <span>Cuisinier</span>
                </button>
                <button
                  type="button"
                  (click)="setRoleFilter('HOUSEKEEPING')"
                  data-testid="filter-role-HOUSEKEEPING"
                  [class]="filterButtonClass('HOUSEKEEPING')"
                >
                  <span class="material-symbols-outlined text-[20px]" aria-hidden="true">cleaning_services</span>
                  <span>Ménage</span>
                </button>

                <button
                  type="button"
                  (click)="openCreateShiftModal()"
                  data-testid="btn-open-create-shift"
                  class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#0A2540] hover:bg-[#13385c] px-5 py-3 text-[18px] font-bold text-white shadow-sm cursor-pointer"
                >
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">add_circle</span>
                  <span>Planifier un service</span>
                </button>
              </div>
            </div>

            <!-- Vue Mobile / Tablette (< 1024px) : empilée sans aucun scroll horizontal -->
            <div class="lg:hidden space-y-4" data-testid="global-mobile-cards">
              @for (emp of filteredEmployees(); track emp.id) {
                <article class="rounded-2xl border border-slate-300 bg-slate-50 p-4 space-y-3">
                  <div class="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <span class="text-[20px] font-bold text-[#0A2540]">{{ emp.fullName }}</span>
                    <span class="rounded-full bg-slate-200 px-3 py-1 text-[18px] font-semibold text-slate-900">
                      {{ tradeLabel(emp.role) }}
                    </span>
                  </div>
                  @if (shiftsForEmployee(emp.id).length === 0) {
                    <p class="text-[18px] text-slate-700">Aucun service cette semaine.</p>
                  } @else {
                    <div class="space-y-2">
                      @for (shift of shiftsForEmployee(emp.id); track shift.id) {
                        <button
                          type="button"
                          (click)="openEditShiftModal(shift)"
                          class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-white p-3 text-left flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                        >
                          <span class="text-[18px] font-bold text-[#0A2540]">
                            {{ formatDateFr(shift.date) }} &bull; {{ shift.heureDebut }}–{{ shift.heureFin }}
                          </span>
                          <span [class]="statusBadgeClass(shift.statut)">
                            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">{{ statusIcon(shift.statut) }}</span>
                            <span>{{ statusLabel(shift.statut) }}</span>
                          </span>
                        </button>
                      }
                    </div>
                  }
                </article>
              }
            </div>

            <!-- Vue Bureau (>= 1024px) : calendrier hebdomadaire par employé et par jour -->
            <div class="hidden lg:block w-full overflow-x-auto" data-testid="global-desktop-grid">
              <table class="w-full border-collapse text-left text-[18px]">
                <thead>
                  <tr class="border-b-2 border-slate-300 bg-slate-100 text-[#0A2540]">
                    <th class="p-3 font-extrabold min-w-[200px]">Employé</th>
                    @for (col of weekDays(); track col.dateKey) {
                      <th class="p-3 font-extrabold min-w-[140px]">{{ col.shortLabel }}</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (emp of filteredEmployees(); track emp.id) {
                    <tr class="border-b border-slate-200 align-top">
                      <td class="p-3">
                        <div class="font-bold text-[#0A2540]">{{ emp.fullName }}</div>
                        <div class="text-[18px] text-slate-700">{{ tradeLabel(emp.role) }}</div>
                      </td>
                      @for (col of weekDays(); track col.dateKey) {
                        <td class="p-2 space-y-2">
                          @for (shift of shiftsForEmployeeDay(emp.id, col.dateKey); track shift.id) {
                            <button
                              type="button"
                              (click)="openEditShiftModal(shift)"
                              [attr.data-testid]="'global-shift-cell-' + shift.id"
                              class="w-full min-h-[64px] rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 p-2.5 text-left space-y-1 cursor-pointer"
                            >
                              <div class="font-bold text-[#0A2540] text-[18px]">
                                {{ shift.heureDebut }}–{{ shift.heureFin }}
                              </div>
                              <div [class]="statusBadgeClass(shift.statut)">
                                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                                  {{ statusIcon(shift.statut) }}
                                </span>
                                <span>{{ statusLabel(shift.statut) }}</span>
                              </div>
                            </button>
                          }
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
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
  readonly shiftsService = inject(ShiftsService);

  readonly isDirector = computed(() => this.authService?.isDirector() ?? false);
  readonly isOnline = computed(() => this.networkService?.isOnline() ?? true);

  readonly activeTab = signal<'my' | 'global'>('my');
  readonly weekStartKey = signal<string>(getWeekStartMondayKey(getDakarDateKey()));
  readonly roleFilter = signal<string>('TOUS');

  readonly templates = this.shiftsService.templates;
  readonly employees = this.shiftsService.employees;
  readonly colleagues = this.shiftsService.colleagues;
  readonly notifications = this.shiftsService.shiftNotifications;
  readonly pendingDirection = this.shiftsService.pendingDirectionRequests;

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
      const shortLabel = dt.toLocaleDateString('fr-FR', {
        timeZone: 'Africa/Dakar',
        weekday: 'short',
        day: '2-digit',
        month: '2-digit',
      });
      cols.push({ dateKey, label: this.formatDateFr(dateKey), shortLabel });
    }
    return cols;
  });

  readonly filteredEmployees = computed(() => {
    const role = this.roleFilter();
    const all = this.employees();
    if (role === 'TOUS') return all;
    if (role === 'CUISINIER') {
      return all.filter((e) => {
        const norm = String(normalizeLegacyRole(e.role)).toUpperCase();
        return norm === 'CUISINIER' || norm === 'CUISINE';
      });
    }
    return all.filter((e) => String(e.role).toUpperCase() === role);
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
    if (this.isDirector()) {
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
    if (this.isDirector()) {
      await Promise.all([
        this.shiftsService.loadEmployees(),
        this.shiftsService.loadPendingDirectionRequests(),
        this.loadWeekGlobalShifts(),
      ]);
    }
  }

  setTab(tab: 'my' | 'global'): void {
    this.activeTab.set(tab);
    if (tab === 'my') {
      void this.refreshMyView();
    } else if (this.isDirector()) {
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
    await Promise.all([
      this.shiftsService.loadEmployees(),
      this.shiftsService.loadPendingDirectionRequests(),
      this.loadWeekGlobalShifts(),
    ]);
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

  setRoleFilter(role: string): void {
    this.roleFilter.set(role);
    void this.loadWeekGlobalShifts();
  }

  filterButtonClass(role: string): string {
    const active = this.roleFilter() === role;
    return active
      ? 'inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#005e6a] px-4 py-3 text-[18px] font-bold text-white cursor-pointer'
      : 'inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-[18px] font-bold text-[#0A2540] hover:bg-slate-50 cursor-pointer';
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
        return 'event_available';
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
