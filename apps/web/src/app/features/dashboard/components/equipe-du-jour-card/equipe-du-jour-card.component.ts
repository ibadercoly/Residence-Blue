import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DailyStaffMemberDto } from '@residence-blue/shared';
import { AuthService } from '../../../../core/services/auth.service';
import { DailyStaffService } from '../../../../core/services/daily-staff.service';

/**
 * Carte « Équipe du jour » de l’accueil : réservée à la réception et à la
 * direction. Chaque état est recalculé par le serveur (base + date de Dakar).
 */
@Component({
  selector: 'app-equipe-du-jour-card',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full min-w-0' },
  template: `
    <section
      data-testid="equipe-du-jour-card"
      class="w-full min-w-0 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm space-y-4"
    >
      <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div class="min-w-0">
          <h2 class="flex items-center gap-2 text-base font-bold text-stone-900">
            <span class="material-symbols-outlined text-xl text-[#005e6a]" aria-hidden="true">groups</span>
            <span>Équipe du jour</span>
          </h2>
          <p class="mt-1 text-xs text-stone-500">
            Journée de service de 04:00 à 04:00 (Dakar)
            @if (overview()?.serviceDate) {
              &bull; {{ overview()!.serviceDate }}
            }
          </p>
        </div>
        <button
          type="button"
          data-testid="btn-refresh-equipe-du-jour"
          (click)="refresh()"
          [disabled]="service.loading()"
          class="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
        >
          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">refresh</span>
          <span>Actualiser</span>
        </button>
      </div>

      @if (service.errorMessage(); as error) {
        <p
          role="alert"
          data-testid="equipe-du-jour-error"
          class="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900"
        >
          {{ error }}
        </p>
      }

      @if (service.successMessage(); as success) {
        <p
          role="status"
          data-testid="equipe-du-jour-success"
          class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          {{ success }}
        </p>
      }

      @if (service.loading() && !overview()) {
        <p class="text-sm text-stone-500">Chargement de l’équipe du jour...</p>
      } @else if (overview(); as data) {
        <div class="grid grid-cols-1 gap-3 lg:grid-cols-3">
          @for (group of data.groups; track group.trade) {
            <div
              [attr.data-testid]="'equipe-groupe-' + group.trade"
              class="min-w-0 rounded-xl border border-stone-200 bg-stone-50/60 p-3.5 space-y-2.5"
            >
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-sm font-bold text-stone-900">{{ group.label }}</h3>
                <span class="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-stone-600 border border-stone-200">
                  {{ group.inServiceCount }}/{{ group.members.length }} en service
                </span>
              </div>

              @if (group.inServiceCount === 0) {
                <div
                  role="alert"
                  [attr.data-testid]="'equipe-aucun-' + group.trade"
                  class="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900"
                >
                  <span class="material-symbols-outlined text-[18px] text-amber-700" aria-hidden="true">warning</span>
                  <span>{{ emptyTradeMessage(group.trade) }}</span>
                </div>
              }

              @if (group.members.length === 0) {
                <p class="text-xs text-stone-500">Aucun compte pour ce métier.</p>
              } @else {
                <ul class="space-y-2">
                  @for (member of group.members; track member.id) {
                    <li
                      [attr.data-testid]="'equipe-membre-' + member.id"
                      class="min-w-0 rounded-lg bg-white px-3 py-2.5 border border-stone-200 space-y-2"
                    >
                      <div class="flex items-start justify-between gap-2">
                        <div class="min-w-0">
                          <p class="truncate text-sm font-bold text-stone-900" [title]="member.fullName">
                            {{ member.fullName }}
                          </p>
                          <p class="text-[11px] text-stone-500">
                            {{ member.workDays.length === 0 ? 'Aucun jour coché' : workDaysLabel(member) }}
                          </p>
                        </div>
                        <span [class]="statusBadgeClass(member)">{{ member.statusLabel }}</span>
                      </div>

                      <div class="flex flex-wrap gap-2">
                        @if (member.inService) {
                          <button
                            type="button"
                            [attr.data-testid]="'btn-staff-absent-' + member.id"
                            [disabled]="service.saving()"
                            (click)="markAbsent(member)"
                            class="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
                          >
                            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">person_off</span>
                            <span>Absent aujourd’hui</span>
                          </button>
                        }
                      </div>
                    </li>
                  }
                </ul>

                @if (replacementCandidates(group.members).length > 0) {
                  <div class="flex flex-col gap-2 pt-1 border-t border-stone-200">
                    <label class="text-xs font-semibold text-stone-700" [attr.for]="'replace-' + group.trade">
                      Choisir un compte {{ group.label.toLowerCase() }}
                    </label>
                    <div class="flex flex-wrap items-center gap-2">
                      <select
                        [id]="'replace-' + group.trade"
                        [attr.data-testid]="'select-replacement-' + group.trade"
                        (change)="setReplacement(group.trade, $any($event.target).value)"
                        class="min-h-[44px] w-full min-w-[180px] flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-800"
                      >
                        <option value="">Choisir un remplaçant…</option>
                        @for (cand of replacementCandidates(group.members); track cand.id) {
                          <option [value]="cand.id" [selected]="selectedReplacement(group.trade) === cand.id">
                            {{ cand.fullName }}
                          </option>
                        }
                      </select>
                      <button
                        type="button"
                        [attr.data-testid]="'btn-add-replacement-' + group.trade"
                        [disabled]="service.saving() || !selectedReplacement(group.trade)"
                        (click)="addSelectedReplacement(group.trade)"
                        class="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        <span class="material-symbols-outlined text-[18px]" aria-hidden="true">person_add</span>
                        <span>Ajouter un remplaçant</span>
                      </button>
                    </div>
                  </div>
                }
              }
            </div>
          }
        </div>

        <div
          data-testid="equipe-chambres-a-nettoyer"
          class="min-w-0 rounded-xl border border-stone-200 p-3.5 space-y-2.5"
        >
          <h3 class="text-sm font-bold text-stone-900">Chambres à nettoyer</h3>
          @if (data.cleaningRooms.length === 0) {
            <p class="text-xs text-stone-500">Aucune chambre en attente de ménage.</p>
          } @else {
            <ul class="space-y-2">
              @for (room of data.cleaningRooms; track room.id) {
                <li
                  [attr.data-testid]="'equipe-chambre-' + room.id"
                  class="flex flex-col gap-2 rounded-lg border border-stone-200 bg-stone-50/60 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div class="min-w-0 text-sm">
                    <p class="font-bold text-stone-900">Chambre {{ room.number }}</p>
                    <p class="text-[11px] text-stone-500">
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
                      class="min-h-[44px] max-w-[220px] rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-800"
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
                      class="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#005e6a] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#004c56] disabled:opacity-50"
                    >
                      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">assignment_ind</span>
                      <span>Confier</span>
                    </button>
                  </div>
                </li>
              }
            </ul>
          }
        </div>
      }
    </section>
  `,
})
export class EquipeDuJourCardComponent implements OnInit {
  readonly service = inject(DailyStaffService);
  private readonly authService = inject(AuthService, { optional: true });

  readonly overview = this.service.overview;
  private readonly selectedByRoom = signal<Record<string, string>>({});
  private readonly replacementByTrade = signal<Record<string, string>>({});

  readonly housekeepersInService = computed<DailyStaffMemberDto[]>(() => {
    const menage = this.overview()?.groups.find((group) => group.trade === 'MENAGE');
    return (menage?.members ?? []).filter((member) => member.inService);
  });

  ngOnInit(): void {
    if (this.canSeeCard()) {
      void this.service.loadOverview();
    }
  }

  canSeeCard(): boolean {
    const user = this.authService?.currentUser();
    if (!user) return false;
    const role = String(user.role || '').toUpperCase();
    return role === 'DIRECTION' || role === 'RECEPTION';
  }

  refresh(): void {
    void this.service.loadOverview();
  }

  workDaysLabel(member: DailyStaffMemberDto): string {
    const names = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
    return member.workDays
      .slice()
      .sort((a, b) => a - b)
      .map((day) => names[day - 1] ?? String(day))
      .join(' · ');
  }

  statusBadgeClass(member: DailyStaffMemberDto): string {
    const base =
      'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap';
    switch (member.status) {
      case 'EN_SERVICE':
        return `${base} border-emerald-200 bg-emerald-50 text-emerald-800`;
      case 'REMPLACANT':
        return `${base} border-teal-200 bg-teal-50 text-teal-800`;
      case 'ABSENT':
        return `${base} border-rose-200 bg-rose-50 text-rose-800`;
      case 'JOURNEE_TERMINEE':
        return `${base} border-stone-200 bg-stone-100 text-stone-700`;
      default:
        return `${base} border-amber-200 bg-amber-50 text-amber-900`;
    }
  }

  selectedHousekeeper(roomId: string): string {
    return this.selectedByRoom()[roomId] ?? '';
  }

  setHousekeeper(roomId: string, housekeeperId: string): void {
    this.selectedByRoom.update((current) => ({ ...current, [roomId]: housekeeperId }));
  }

  markAbsent(member: DailyStaffMemberDto): void {
    void this.service.addAbsence(member.id).catch(() => undefined);
  }

  emptyTradeMessage(trade: string): string {
    switch (trade) {
      case 'CUISINE':
        return "Personne n'est en service en cuisine";
      case 'TECHNIQUE':
        return "Personne n'est en service en technique";
      default:
        return "Personne n'est en service en ménage";
    }
  }

  replacementCandidates(members: DailyStaffMemberDto[]): DailyStaffMemberDto[] {
    return members.filter((member) => !member.inService && member.status === 'REPOS');
  }

  selectedReplacement(trade: string): string {
    return this.replacementByTrade()[trade] ?? '';
  }

  setReplacement(trade: string, userId: string): void {
    this.replacementByTrade.update((current) => ({ ...current, [trade]: userId }));
  }

  addSelectedReplacement(trade: string): void {
    const userId = this.selectedReplacement(trade);
    if (!userId) return;
    this.replacementByTrade.update((current) => ({ ...current, [trade]: '' }));
    void this.service.addReplacement(userId).catch(() => undefined);
  }

  assignRoom(roomId: string): void {
    const housekeeperId = this.selectedHousekeeper(roomId);
    if (!housekeeperId) return;
    void this.service.assignCleaningRoom(roomId, housekeeperId).catch(() => undefined);
  }
}
