import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  DailyStaffGroupDto,
  DailyStaffOverviewDto,
  DailyStaffReplacementCandidateDto,
  DailyStaffShiftRowDto,
  StaffTrade,
  hasScreenAccess,
  isDirectorAccount,
  normalizeLegacyRole,
} from '@residence-blue/shared';
import { AuthService } from '../../../../core/services/auth.service';
import { DailyStaffService } from '../../../../core/services/daily-staff.service';
import { ModalShellComponent } from '../../../../shared/components/modal-shell/modal-shell.component';

const WEEKDAYS_FR = [
  'dimanche',
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
];

const MONTHS_SHORT_FR = [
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

@Component({
  selector: 'app-equipe-du-jour-card',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full min-w-0' },
  template: `
    @if (canSeeCard()) {
      <section
        data-testid="equipe-du-jour-card"
        class="min-w-0 w-full overflow-x-hidden rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-4 sm:p-5 shadow-sm space-y-4"
      >
        <!-- En-tête : Titre + Bascule Aujourd'hui / Demain + Voir le planning -->
        <header class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <h2
              data-testid="equipe-du-jour-title"
              class="flex items-center gap-2 font-headline text-xl font-bold text-[#0A2540]"
            >
              <span class="material-symbols-outlined text-[24px] text-[#005e6a]" aria-hidden="true">
                badge
              </span>
              <span>{{ headerTitle() }}</span>
            </h2>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Choisir le jour affiché"
              class="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1"
            >
              <button
                type="button"
                data-testid="btn-day-today"
                [attr.aria-pressed]="service.dayMode() === 'today'"
                (click)="switchDay('today')"
                [class]="
                  service.dayMode() === 'today'
                    ? 'min-h-[44px] rounded-lg bg-[#005e6a] px-3.5 py-2 text-base font-bold text-white shadow-sm cursor-pointer whitespace-nowrap'
                    : 'min-h-[44px] rounded-lg px-3.5 py-2 text-base font-semibold text-slate-800 hover:bg-white cursor-pointer whitespace-nowrap'
                "
              >
                Aujourd’hui
              </button>
              <button
                type="button"
                data-testid="btn-day-tomorrow"
                [attr.aria-pressed]="service.dayMode() === 'tomorrow'"
                (click)="switchDay('tomorrow')"
                [class]="
                  service.dayMode() === 'tomorrow'
                    ? 'min-h-[44px] rounded-lg bg-[#005e6a] px-3.5 py-2 text-base font-bold text-white shadow-sm cursor-pointer whitespace-nowrap'
                    : 'min-h-[44px] rounded-lg px-3.5 py-2 text-base font-semibold text-slate-800 hover:bg-white cursor-pointer whitespace-nowrap'
                "
              >
                Demain
              </button>
            </div>

            <a
              routerLink="/planning-personnel"
              [queryParams]="{ date: activeDateKey() }"
              data-testid="btn-voir-planning"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-base font-bold text-[#0A2540] hover:bg-slate-50 whitespace-nowrap"
            >
              <span class="material-symbols-outlined text-[20px] text-[#005e6a]" aria-hidden="true">
                calendar_month
              </span>
              <span>Voir le planning</span>
            </a>

            <button
              type="button"
              data-testid="btn-refresh-equipe"
              (click)="refresh()"
              [disabled]="service.loading()"
              class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-base font-semibold text-[#0A2540] hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">refresh</span>
              <span>Actualiser</span>
            </button>
          </div>
        </header>

        @if (service.errorMessage(); as err) {
          <p
            role="alert"
            data-testid="equipe-error"
            class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-base font-semibold text-rose-900"
          >
            {{ err }}
          </p>
        }

        @if (service.successMessage(); as success) {
          <p
            role="status"
            data-testid="equipe-success"
            class="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-base font-semibold text-emerald-950"
          >
            {{ success }}
          </p>
        }

        @if (service.loading() && !overview()) {
          <p class="text-base text-slate-700">Chargement de l’équipe depuis le planning...</p>
        } @else if (overview(); as data) {
          <!-- Bandeaux d'alertes en direct (1h avant service vide / commande sans personne en service) -->
          @if (visibleAlerts().length > 0) {
            <div class="space-y-2" data-testid="equipe-alerts-container">
              @for (alert of visibleAlerts(); track alert.trade + '-' + alert.kind + '-' + (alert.heureDebut || '')) {
                <div
                  role="alert"
                  [attr.data-testid]="alertTestId(alert)"
                  class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-base font-bold text-amber-950"
                >
                  <div class="flex items-center gap-2.5 min-w-0">
                    <span class="material-symbols-outlined text-[22px] text-amber-800 shrink-0" aria-hidden="true">
                      warning
                    </span>
                    <span class="min-w-0 break-words">{{ alert.message }}</span>
                  </div>
                  <button
                    type="button"
                    [attr.data-testid]="'btn-alert-add-replacement-' + alert.trade"
                    (click)="openReplacementModalForTrade(alert.trade)"
                    class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-900 hover:bg-amber-950 px-3.5 py-2 text-base font-bold text-white cursor-pointer whitespace-nowrap"
                  >
                    <span class="material-symbols-outlined text-[20px]" aria-hidden="true">person_add</span>
                    <span>Ajouter un remplaçant</span>
                  </button>
                </div>
              }
            </div>
          }

          <!-- Blocs par métier (Cuisine, Ménage, Technique ; 1 seul si accès restreint) -->
          <div
            [class]="
              visibleGroups().length === 1
                ? 'grid grid-cols-1 gap-4'
                : 'grid grid-cols-1 gap-4 lg:grid-cols-3'
            "
          >
            @for (group of visibleGroups(); track group.trade) {
              <div
                [attr.data-testid]="'equipe-groupe-' + group.trade"
                class="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3"
              >
                <div class="space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <span class="material-symbols-outlined text-[22px] text-[#005e6a]" aria-hidden="true">
                        {{ tradeIcon(group.trade) }}
                      </span>
                      <h3 class="text-lg font-extrabold text-[#0A2540]">{{ group.label }}</h3>
                    </div>
                    <span
                      [attr.data-testid]="'equipe-count-' + group.trade"
                      class="rounded-full border border-slate-300 bg-white px-3 py-1 text-base font-bold text-[#0A2540]"
                    >
                      @if (data.dayMode === 'today') {
                        {{ group.inServiceCount }} en service
                      } @else {
                        {{ group.shifts.length }} prévu(s)
                      }
                    </span>
                  </div>

                  @if (group.shifts.length === 0) {
                    <div
                      [attr.data-testid]="'equipe-vide-' + group.trade"
                      class="rounded-xl border border-dashed border-slate-300 bg-white px-3.5 py-3 text-base text-slate-700"
                    >
                      Aucun service planifié pour {{ data.dayMode === 'tomorrow' ? 'demain' : 'aujourd’hui' }}.
                    </div>
                  } @else {
                    <ul class="space-y-2.5">
                      @for (row of group.shifts; track row.shiftId) {
                        <li
                          [attr.data-testid]="'equipe-shift-' + row.shiftId"
                          class="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                        >
                          <div class="flex flex-wrap items-start justify-between gap-2">
                            <div class="min-w-0 space-y-0.5">
                              <p class="text-base font-bold text-[#0A2540]" [attr.data-testid]="'shift-hours-' + row.shiftId">
                                {{ row.teamLabel }} {{ row.heureDebut }} à {{ row.heureFin }}
                              </p>
                              <a
                                routerLink="/planning-personnel"
                                [queryParams]="{
                                  date: row.date,
                                  role: tradeToFilterRole(row.trade),
                                  employe: row.employeeId
                                }"
                                [attr.data-testid]="'link-employee-planning-' + row.employeeId"
                                class="inline-flex items-center gap-1 text-base font-bold text-[#005e6a] underline hover:text-[#00464f] break-words"
                              >
                                <span>{{ row.employeeName }}</span>
                              </a>
                            </div>

                            <span
                              [attr.data-testid]="'shift-badge-' + row.shiftId"
                              [class]="presenceBadgeClass(row)"
                            >
                              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">
                                {{ presenceIcon(row) }}
                              </span>
                              <span>{{ row.statusLabel }}</span>
                            </span>
                          </div>

                          @if (canModifyShiftRow(row)) {
                            <div class="flex flex-wrap gap-2 pt-1">
                              <button
                                type="button"
                                [attr.data-testid]="'btn-shift-absent-' + row.shiftId"
                                [disabled]="service.saving()"
                                (click)="markAbsent(row)"
                                class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-base font-bold text-rose-900 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                              >
                                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">person_off</span>
                                <span>Absent aujourd’hui</span>
                              </button>

                              <button
                                type="button"
                                [attr.data-testid]="'btn-shift-hours-' + row.shiftId"
                                [disabled]="service.saving()"
                                (click)="openEditHoursModal(row)"
                                class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-bold text-[#0A2540] hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                              >
                                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">schedule</span>
                                <span>Modifier les heures</span>
                              </button>
                            </div>
                          } @else if (row.presenceStatus === 'ABSENT' && group.candidates.length > 0) {
                            <div class="pt-1">
                              <button
                                type="button"
                                [attr.data-testid]="'btn-shift-replace-' + row.shiftId"
                                (click)="openReplacementModalForShift(row)"
                                class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-base font-bold text-emerald-950 hover:bg-emerald-100 cursor-pointer"
                              >
                                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">person_add</span>
                                <span>Choisir un remplaçant</span>
                              </button>
                            </div>
                          }
                        </li>
                      }
                    </ul>
                  }
                </div>

                @if (group.candidates.length > 0) {
                  <div class="pt-2 border-t border-slate-200">
                    <button
                      type="button"
                      [attr.data-testid]="'btn-group-replace-' + group.trade"
                      (click)="openReplacementModalForTrade(group.trade)"
                      class="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#005e6a]/40 bg-white px-3.5 py-2 text-base font-bold text-[#005e6a] hover:bg-[#005e6a]/5 cursor-pointer"
                    >
                      <span class="material-symbols-outlined text-[20px]" aria-hidden="true">person_add</span>
                      <span>Choisir un remplaçant</span>
                    </button>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Chambres à nettoyer (uniquement si accès Ménage / direction / réception) -->
          @if (canSeeHousekeepingSection()) {
            <div
              data-testid="equipe-chambres-a-nettoyer"
              class="min-w-0 rounded-xl border border-slate-200 p-4 space-y-3"
            >
              <h3 class="text-lg font-extrabold text-[#0A2540]">Chambres à nettoyer</h3>
              @if (data.cleaningRooms.length === 0) {
                <p class="text-base text-slate-700">Aucune chambre en attente de ménage.</p>
              } @else {
                <ul class="space-y-2">
                  @for (room of data.cleaningRooms; track room.id) {
                    <li
                      [attr.data-testid]="'equipe-chambre-' + room.id"
                      class="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div class="min-w-0 text-base">
                        <p class="font-bold text-[#0A2540]">Chambre {{ room.number }}</p>
                        <p class="text-base text-slate-700">
                          Étage {{ room.floor }}
                          &bull;
                          {{ room.assignedHousekeeperName ? 'Confiée à ' + room.assignedHousekeeperName : 'Non confiée' }}
                        </p>
                      </div>
                      <div class="flex flex-wrap items-center gap-2">
                        <label class="sr-only" [attr.for]="'housekeeper-' + room.id">Personne du Ménage</label>
                        <select
                          [id]="'housekeeper-' + room.id"
                          [attr.data-testid]="'select-housekeeper-' + room.id"
                          (change)="setHousekeeper(room.id, $any($event.target).value)"
                          class="min-h-[44px] w-full sm:w-auto sm:min-w-[200px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-[#0A2540]"
                        >
                          <option value="">Choisir…</option>
                          @for (hk of housekeepersInService(); track hk.id) {
                            <option [value]="hk.id" [selected]="selectedHousekeeper(room.id) === hk.id">
                              {{ hk.fullName }}
                            </option>
                          }
                        </select>
                        <button
                          type="button"
                          [attr.data-testid]="'btn-confier-chambre-' + room.id"
                          [disabled]="service.saving() || !selectedHousekeeper(room.id)"
                          (click)="assignRoom(room.id)"
                          class="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#005e6a] px-4 py-2 text-base font-bold text-white hover:bg-[#004c56] disabled:opacity-50 cursor-pointer"
                        >
                          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">assignment_ind</span>
                          <span>Confier</span>
                        </button>
                      </div>
                    </li>
                  }
                </ul>
              }
            </div>
          }
        }
      </section>

      <!-- Modale : Choisir un remplaçant (ModalShellComponent) -->
      <app-modal-shell
        [isOpen]="replacementTrade() !== null"
        title="Choisir un remplaçant"
        icon="person_add"
        testId="modal-choose-replacement"
        (closed)="closeReplacementModal()"
      >
        <div modal-body class="space-y-4 text-base text-[#0A2540]">
          @if (replacementShiftTarget(); as target) {
            <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1">
              <p class="font-bold">Service remplacé : {{ target.employeeName }}</p>
              <p class="text-slate-700">{{ target.teamLabel }} {{ target.heureDebut }} à {{ target.heureFin }}</p>
            </div>
          }

          <label class="block space-y-2">
            <span class="block font-bold">Personne disponible dans ce métier</span>
            <select
              [(ngModel)]="selectedReplacementUserId"
              (ngModelChange)="doubleShiftWarning.set(null)"
              data-testid="select-modal-replacement"
              class="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-base text-[#0A2540]"
            >
              <option value="">Choisir un remplaçant…</option>
              @for (cand of modalReplacementCandidates(); track cand.id) {
                <option [value]="cand.id">
                  {{ cand.fullName }}{{ cand.otherShiftsSummary ? ' (Déjà prévu : ' + cand.otherShiftsSummary + ')' : '' }}
                </option>
              }
            </select>
          </label>

          @if (doubleShiftWarning(); as warn) {
            <div
              role="alert"
              data-testid="double-shift-warning"
              class="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-base font-bold text-amber-950 flex items-start gap-2.5"
            >
              <span class="material-symbols-outlined text-[22px] text-amber-800 shrink-0" aria-hidden="true">warning</span>
              <span>{{ warn }}</span>
            </div>
          }

          @if (modalError(); as err) {
            <p role="alert" class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 font-bold text-rose-900">
              {{ err }}
            </p>
          }
        </div>

        <div modal-footer class="w-full flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            (click)="closeReplacementModal()"
            data-testid="btn-cancel-replacement"
            class="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-base font-bold text-[#0A2540] cursor-pointer"
          >
            Annuler
          </button>
          @if (doubleShiftWarning()) {
            <button
              type="button"
              [disabled]="service.saving()"
              (click)="confirmReplacement(true)"
              data-testid="btn-confirm-double-shift"
              class="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-800 hover:bg-amber-900 px-5 py-2.5 text-base font-bold text-white cursor-pointer"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">check_circle</span>
              <span>Continuer</span>
            </button>
          } @else {
            <button
              type="button"
              [disabled]="service.saving() || !selectedReplacementUserId"
              (click)="confirmReplacement(false)"
              data-testid="btn-submit-replacement"
              class="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#005e6a] hover:bg-[#004c56] disabled:opacity-50 px-5 py-2.5 text-base font-bold text-white cursor-pointer"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">person_add</span>
              <span>Ajouter au planning</span>
            </button>
          }
        </div>
      </app-modal-shell>

      <!-- Modale : Modifier les heures pour la journée (ModalShellComponent) -->
      <app-modal-shell
        [isOpen]="editingHoursShift() !== null"
        title="Modifier les heures du jour"
        icon="schedule"
        testId="modal-edit-day-hours"
        (closed)="closeEditHoursModal()"
      >
        @if (editingHoursShift(); as shift) {
          <div modal-body class="space-y-4 text-base text-[#0A2540]">
            <p class="font-bold">
              {{ shift.employeeName }} — {{ shift.teamLabel }} ({{ shift.date }})
            </p>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label class="block space-y-1.5">
                <span class="block font-bold">Heure de début</span>
                <input
                  type="time"
                  [(ngModel)]="editStart"
                  data-testid="input-edit-shift-start"
                  class="min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base text-[#0A2540]"
                />
              </label>
              <label class="block space-y-1.5">
                <span class="block font-bold">Heure de fin</span>
                <input
                  type="time"
                  [(ngModel)]="editEnd"
                  data-testid="input-edit-shift-end"
                  class="min-h-[48px] w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base text-[#0A2540]"
                />
              </label>
            </div>
            @if (modalError(); as err) {
              <p role="alert" class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 font-bold text-rose-900">
                {{ err }}
              </p>
            }
          </div>
        }
        <div modal-footer class="w-full flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            (click)="closeEditHoursModal()"
            data-testid="btn-cancel-edit-hours"
            class="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-base font-bold text-[#0A2540] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            [disabled]="service.saving()"
            (click)="submitEditHours()"
            data-testid="btn-save-edit-hours"
            class="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#005e6a] hover:bg-[#004c56] disabled:opacity-50 px-5 py-2.5 text-base font-bold text-white cursor-pointer"
          >
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">save</span>
            <span>Enregistrer</span>
          </button>
        </div>
      </app-modal-shell>
    }
  `,
})
export class EquipeDuJourCardComponent implements OnInit, OnDestroy {
  readonly service = inject(DailyStaffService);
  private readonly authService = inject(AuthService, { optional: true });

  readonly overview = this.service.overview;
  private readonly selectedByRoom = signal<Record<string, string>>({});

  readonly replacementTrade = signal<StaffTrade | null>(null);
  readonly replacementShiftTarget = signal<DailyStaffShiftRowDto | null>(null);
  readonly doubleShiftWarning = signal<string | null>(null);
  readonly modalError = signal<string | null>(null);
  selectedReplacementUserId = '';

  readonly editingHoursShift = signal<DailyStaffShiftRowDto | null>(null);
  editStart = '08:00';
  editEnd = '16:00';

  readonly activeDateKey = computed(() => this.overview()?.serviceDate ?? '');

  readonly headerTitle = computed(() => {
    const data = this.overview();
    if (!data) return 'Équipe du jour';
    const dt = new Date(`${data.serviceDate}T12:00:00.000Z`);
    const dayName = WEEKDAYS_FR[dt.getUTCDay()] ?? '';
    const dayNum = dt.getUTCDate();
    const monthShort = MONTHS_SHORT_FR[dt.getUTCMonth()] ?? '';
    return `Équipe du jour, ${dayName} ${dayNum} ${monthShort}`;
  });

  readonly visibleGroups = computed<DailyStaffGroupDto[]>(() => {
    const data = this.overview();
    if (!data) return [];
    const allowed = this.allowedTradesForCurrentUser();
    return data.groups.filter((g) => allowed.includes(g.trade));
  });

  readonly visibleAlerts = computed(() => {
    const data = this.overview();
    if (!data) return [];
    const allowed = this.allowedTradesForCurrentUser();
    return (data.alerts ?? []).filter((a) => allowed.includes(a.trade));
  });

  readonly housekeepersInService = computed(() => {
    const menage = this.overview()?.groups.find((g) => g.trade === 'MENAGE');
    if (!menage) return [];
    const unique = new Map<string, { id: string; fullName: string }>();
    for (const shift of menage.shifts) {
      if (shift.inService) {
        unique.set(shift.employeeId, { id: shift.employeeId, fullName: shift.employeeName });
      }
    }
    return Array.from(unique.values());
  });

  readonly modalReplacementCandidates = computed<DailyStaffReplacementCandidateDto[]>(() => {
    const trade = this.replacementTrade();
    const data = this.overview();
    if (!trade || !data) return [];
    const group = data.groups.find((g) => g.trade === trade);
    if (!group) return [];
    const target = this.replacementShiftTarget();
    return group.candidates.filter((c) => !target || c.id !== target.employeeId);
  });

  ngOnInit(): void {
    if (this.canSeeCard()) {
      void this.service.loadOverview('today');
      this.service.connectOverviewStream();
    }
  }

  ngOnDestroy(): void {
    this.service.disconnectOverviewStream();
  }

  canSeeCard(): boolean {
    const user = this.authService?.currentUser();
    if (!user) return false;
    const role = String(normalizeLegacyRole(user.role || '')).toUpperCase();
    return role === 'DIRECTION' || role === 'RECEPTION';
  }

  private allowedTradesForCurrentUser(): StaffTrade[] {
    const user = this.authService?.currentUser();
    if (!user) return [];
    if (isDirectorAccount(user)) return ['CUISINE', 'MENAGE', 'TECHNIQUE'];
    const canCuisine =
      hasScreenAccess(user, 'cuisine', 'LECTURE') ||
      hasScreenAccess(user, 'restaurant', 'LECTURE');
    const canChambres = hasScreenAccess(user, 'chambres', 'LECTURE');
    const trades: StaffTrade[] = [];
    if (canCuisine) trades.push('CUISINE');
    if (canChambres) trades.push('MENAGE', 'TECHNIQUE');
    return trades.length > 0 ? trades : ['CUISINE', 'MENAGE', 'TECHNIQUE'];
  }

  canSeeHousekeepingSection(): boolean {
    return this.allowedTradesForCurrentUser().includes('MENAGE');
  }

  switchDay(day: 'today' | 'tomorrow'): void {
    if (this.service.dayMode() === day) return;
    void this.service.loadOverview(day);
  }

  refresh(): void {
    void this.service.loadOverview(this.service.dayMode());
  }

  tradeIcon(trade: StaffTrade): string {
    switch (trade) {
      case 'CUISINE':
        return 'restaurant';
      case 'MENAGE':
        return 'cleaning_services';
      case 'TECHNIQUE':
        return 'build';
    }
  }

  tradeToFilterRole(trade: StaffTrade): string {
    switch (trade) {
      case 'CUISINE':
        return 'CUISINIER';
      case 'MENAGE':
        return 'HOUSEKEEPING';
      case 'TECHNIQUE':
        return 'MAINTENANCE';
    }
  }

  presenceIcon(row: DailyStaffShiftRowDto): string {
    switch (row.presenceStatus) {
      case 'EN_SERVICE':
        return 'check_circle';
      case 'REMPLACANT':
        return 'swap_horiz';
      case 'ARRIVE_BIENTOT':
        return 'schedule';
      case 'TERMINE':
        return 'task_alt';
      case 'ABSENT':
        return 'person_off';
    }
  }

  presenceBadgeClass(row: DailyStaffShiftRowDto): string {
    const base =
      'inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-base font-bold whitespace-nowrap';
    switch (row.presenceStatus) {
      case 'EN_SERVICE':
        return `${base} border-emerald-300 bg-emerald-50 text-emerald-900`;
      case 'REMPLACANT':
        return `${base} border-teal-300 bg-teal-50 text-teal-900`;
      case 'ARRIVE_BIENTOT':
        return `${base} border-sky-300 bg-sky-50 text-sky-900`;
      case 'ABSENT':
        return `${base} border-rose-300 bg-rose-50 text-rose-900`;
      case 'TERMINE':
        return `${base} border-slate-300 bg-slate-100 text-slate-800`;
    }
  }

  canModifyShiftRow(row: DailyStaffShiftRowDto): boolean {
    return (
      row.presenceStatus !== 'ABSENT' &&
      row.presenceStatus !== 'TERMINE' &&
      row.shiftStatut !== 'ABSENT' &&
      row.shiftStatut !== 'TERMINE'
    );
  }

  alertTestId(alert: DailyStaffOverviewDto['alerts'][number]): string {
    return alert.kind === 'NO_STAFF_IN_SERVICE'
      ? `equipe-aucun-${alert.trade}`
      : `equipe-alerte-${alert.trade}`;
  }

  markAbsent(row: DailyStaffShiftRowDto): void {
    void this.service.addAbsence({ shiftId: row.shiftId, date: row.date }).catch(() => undefined);
  }

  openReplacementModalForTrade(trade: StaffTrade): void {
    this.replacementTrade.set(trade);
    this.replacementShiftTarget.set(null);
    this.selectedReplacementUserId = '';
    this.doubleShiftWarning.set(null);
    this.modalError.set(null);
  }

  openReplacementModalForShift(row: DailyStaffShiftRowDto): void {
    this.replacementTrade.set(row.trade);
    this.replacementShiftTarget.set(row);
    this.selectedReplacementUserId = '';
    this.doubleShiftWarning.set(null);
    this.modalError.set(null);
  }

  closeReplacementModal(): void {
    this.replacementTrade.set(null);
    this.replacementShiftTarget.set(null);
    this.doubleShiftWarning.set(null);
    this.modalError.set(null);
  }

  async confirmReplacement(forceDoubleShift: boolean): Promise<void> {
    const trade = this.replacementTrade();
    if (!trade || !this.selectedReplacementUserId) return;
    this.modalError.set(null);
    try {
      const target = this.replacementShiftTarget();
      const res = await this.service.addReplacement({
        userId: this.selectedReplacementUserId,
        replacedShiftId: target?.shiftId,
        date: target?.date ?? this.overview()?.serviceDate,
        confirmDoubleShift: forceDoubleShift,
      });
      if (res.requiresConfirmation && res.confirmationMessage) {
        this.doubleShiftWarning.set(res.confirmationMessage);
        return;
      }
      this.closeReplacementModal();
    } catch (err) {
      this.modalError.set(
        err instanceof Error ? err.message : 'Impossible d’ajouter le remplaçant.',
      );
    }
  }

  openEditHoursModal(row: DailyStaffShiftRowDto): void {
    this.editingHoursShift.set(row);
    this.editStart = row.heureDebut;
    this.editEnd = row.heureFin;
    this.modalError.set(null);
  }

  closeEditHoursModal(): void {
    this.editingHoursShift.set(null);
    this.modalError.set(null);
  }

  async submitEditHours(): Promise<void> {
    const shift = this.editingHoursShift();
    if (!shift) return;
    this.modalError.set(null);
    try {
      await this.service.updateDayShiftHours(shift.shiftId, {
        heureDebut: this.editStart,
        heureFin: this.editEnd,
      });
      this.closeEditHoursModal();
    } catch (err) {
      this.modalError.set(
        err instanceof Error ? err.message : 'Impossible de modifier ces horaires.',
      );
    }
  }

  selectedHousekeeper(roomId: string): string {
    return this.selectedByRoom()[roomId] ?? '';
  }

  setHousekeeper(roomId: string, housekeeperId: string): void {
    this.selectedByRoom.update((current) => ({ ...current, [roomId]: housekeeperId }));
  }

  assignRoom(roomId: string): void {
    const housekeeperId = this.selectedHousekeeper(roomId);
    if (!housekeeperId) return;
    void this.service.assignCleaningRoom(roomId, housekeeperId).catch(() => undefined);
  }
}
