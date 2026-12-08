import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ShiftReplacementRequestDto } from '@residence-blue/shared';
import { ShiftsService } from '../../../../core/services/shifts.service';
import { ModalShellComponent } from '../../../../shared/components/modal-shell/modal-shell.component';

/**
 * Carte « Demandes en attente » affichée en haut de l'accueil pour la Direction.
 * Permet de consulter et valider/refuser les demandes de remplacement acceptées par un collègue.
 */
@Component({
  selector: 'app-demandes-en-attente-card',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full min-w-0' },
  template: `
    <section
      data-testid="demandes-en-attente-card"
      class="w-full min-w-0 rounded-2xl border border-amber-300 bg-white p-5 shadow-sm space-y-4"
    >
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0">
          <h2 class="flex items-center gap-2 text-[20px] font-bold text-[#0A2540]">
            <span class="material-symbols-outlined text-[24px] text-amber-800" aria-hidden="true">
              swap_horiz
            </span>
            <span>Demandes en attente</span>
            <span
              data-testid="demandes-en-attente-count"
              class="inline-flex items-center gap-1 rounded-full border border-amber-400 bg-amber-100 px-3 py-0.5 text-[18px] font-bold text-amber-950"
            >
              <span class="material-symbols-outlined text-[18px]" aria-hidden="true">schedule</span>
              <span>{{ requests().length }}</span>
            </span>
          </h2>
          <p class="mt-1 text-[18px] text-slate-700">
            Remplacements du personnel acceptés par un collègue et prêts à être validés.
          </p>
        </div>
        <a
          routerLink="/planning-personnel"
          data-testid="demandes-card-open-planning"
          class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border border-[#0A2540] bg-[#0A2540] px-5 py-3 text-[18px] font-bold text-white hover:bg-[#13385c] transition-colors no-underline shrink-0"
        >
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">calendar_month</span>
          <span>Ouvrir le planning personnel</span>
        </a>
      </div>

      @if (requests().length === 0) {
        <div
          data-testid="demandes-en-attente-empty"
          class="flex items-center gap-4 rounded-xl border border-slate-200 dark:border-outline-variant/60 bg-slate-50 dark:bg-surface-container-low px-4 py-4 text-[18px] font-medium text-slate-800 dark:text-on-surface"
        >
          <span
            class="material-symbols-outlined w-6 h-6 shrink-0 inline-flex items-center justify-center text-[22px] text-emerald-800 dark:text-emerald-300"
            aria-hidden="true"
          >
            check_circle
          </span>
          <span class="min-w-0 flex-1 leading-snug">Aucune demande de remplacement en attente de validation.</span>
        </div>
      } @else {
        <ul class="space-y-3" data-testid="demandes-en-attente-list">
          @for (req of requests(); track req.id) {
            <li
              [attr.data-testid]="'demande-attente-item-' + req.id"
              class="flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4"
            >
              <div class="min-w-0 space-y-1">
                <div class="flex flex-wrap items-center gap-2 text-[18px] font-bold text-[#0A2540]">
                  <span class="material-symbols-outlined text-[20px] text-amber-800" aria-hidden="true">
                    hourglass_top
                  </span>
                  <span>{{ req.demandeur?.fullName }} &rarr; {{ req.remplacant?.fullName }}</span>
                  <span class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-0.5 text-[18px] font-semibold text-amber-950">
                    <span class="material-symbols-outlined text-[18px]" aria-hidden="true">pending_actions</span>
                    <span>En attente Direction</span>
                  </span>
                </div>
                <p class="text-[18px] text-slate-800">
                  Service du {{ req.shift?.date }} ({{ req.shift?.heureDebut }}–{{ req.shift?.heureFin }})
                  &bull; Motif : {{ req.motif }}
                </p>
              </div>
              <button
                type="button"
                (click)="openValidateModal(req)"
                [attr.data-testid]="'btn-valider-demande-' + req.id"
                class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-[#005e6a] hover:bg-[#004953] px-5 py-3 text-[18px] font-bold text-white cursor-pointer shrink-0"
              >
                <span class="material-symbols-outlined text-[22px]" aria-hidden="true">fact_check</span>
                <span>Valider / Refuser</span>
              </button>
            </li>
          }
        </ul>
      }
    </section>

    <app-modal-shell
      [isOpen]="selectedRequest() !== null"
      title="Valider un remplacement"
      icon="fact_check"
      testId="modal-valider-remplacement-accueil"
      (closed)="closeModal()"
    >
      @if (selectedRequest(); as req) {
        <div modal-body class="space-y-4 text-[18px] text-slate-900">
          <div class="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
            <p><strong>Employé demandeur :</strong> {{ req.demandeur?.fullName }}</p>
            <p><strong>Collègue remplaçant :</strong> {{ req.remplacant?.fullName }}</p>
            <p><strong>Service :</strong> {{ req.shift?.date }} de {{ req.shift?.heureDebut }} à {{ req.shift?.heureFin }}</p>
            <p><strong>Motif :</strong> {{ req.motif }}</p>
          </div>
          <label class="block space-y-2">
            <span class="block font-bold text-[#0A2540]">Motif en cas de refus (obligatoire pour refuser)</span>
            <textarea
              [(ngModel)]="rejectMotif"
              rows="3"
              placeholder="Indiquez la raison si vous refusez ce remplacement..."
              class="w-full rounded-xl border border-slate-300 px-4 py-3 text-[18px] text-slate-900"
              data-testid="accueil-reject-motif-input"
            ></textarea>
          </label>
          @if (localError()) {
            <p role="alert" class="rounded-xl bg-rose-100 border border-rose-300 px-4 py-3 text-[18px] font-semibold text-rose-950">
              {{ localError() }}
            </p>
          }
        </div>
      }
      <div modal-footer class="w-full flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          (click)="onReject()"
          [disabled]="shiftsService.saving()"
          data-testid="btn-accueil-reject-replacement"
          class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl border-2 border-rose-800 bg-white px-6 py-3 text-[18px] font-bold text-rose-900 hover:bg-rose-50 cursor-pointer"
        >
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">cancel</span>
          <span>Refuser</span>
        </button>
        <button
          type="button"
          (click)="onApprove()"
          [disabled]="shiftsService.saving()"
          data-testid="btn-accueil-approve-replacement"
          class="inline-flex min-h-[64px] items-center justify-center gap-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 px-6 py-3 text-[18px] font-bold text-white cursor-pointer"
        >
          <span class="material-symbols-outlined text-[22px]" aria-hidden="true">check_circle</span>
          <span>Approuver</span>
        </button>
      </div>
    </app-modal-shell>
  `,
})
export class DemandesEnAttenteCardComponent implements OnInit {
  readonly shiftsService = inject(ShiftsService);
  readonly requests = this.shiftsService.pendingDirectionRequests;
  readonly selectedRequest = signal<ShiftReplacementRequestDto | null>(null);
  readonly localError = signal<string | null>(null);
  rejectMotif = '';

  ngOnInit(): void {
    void this.shiftsService.loadPendingDirectionRequests();
  }

  openValidateModal(req: ShiftReplacementRequestDto): void {
    this.rejectMotif = '';
    this.localError.set(null);
    this.selectedRequest.set(req);
  }

  closeModal(): void {
    this.selectedRequest.set(null);
    this.localError.set(null);
  }

  async onApprove(): Promise<void> {
    const req = this.selectedRequest();
    if (!req) return;
    const ok = await this.shiftsService.approveReplacement(req.id);
    if (ok) {
      this.closeModal();
      await this.shiftsService.loadPendingDirectionRequests();
    } else {
      this.localError.set(this.shiftsService.errorMessage());
    }
  }

  async onReject(): Promise<void> {
    const req = this.selectedRequest();
    if (!req) return;
    if (this.rejectMotif.trim().length < 3) {
      this.localError.set('Veuillez saisir un motif de refus (au moins 3 caractères).');
      return;
    }
    const ok = await this.shiftsService.rejectReplacement(req.id, this.rejectMotif.trim());
    if (ok) {
      this.closeModal();
      await this.shiftsService.loadPendingDirectionRequests();
    } else {
      this.localError.set(this.shiftsService.errorMessage());
    }
  }
}
