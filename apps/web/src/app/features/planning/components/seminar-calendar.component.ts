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
import { Router } from '@angular/router';
import {
  SeminarBookingDto,
  SeminarLunchOption,
  SeminarQuoteResponseDto,
} from '@residence-blue/shared';
import { SeminarGuestOption, SeminarService } from '../../../core/services/seminar.service';
import { aujourdhuiDakarIso } from '../../../core/utils/dakar-date.util';
import { ModalShellComponent } from '../../../shared/components/modal-shell/modal-shell.component';

const FRENCH_MONTHS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
] as const;

const FRENCH_MONTHS_SHORT = [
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
] as const;

const FRENCH_WEEKDAYS_SHORT = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

export interface CalendarDayCell {
  dateIso: string;
  dayNumber: number;
  weekdayLabel: string;
  inCurrentMonth: boolean;
  isToday: boolean;
  isPast: boolean;
  booking: SeminarBookingDto | null;
  isBandStart: boolean;
  isBandEnd: boolean;
  isBandMiddle: boolean;
}

function formatSpaceNumber(val: number): string {
  return String(Math.round(val)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatShortFrPeriod(startIso: string, endIso: string): string {
  const [, m1, d1] = startIso.split('-').map(Number);
  const [, m2, d2] = endIso.split('-').map(Number);
  const sm1 = FRENCH_MONTHS_SHORT[(m1 || 1) - 1];
  const sm2 = FRENCH_MONTHS_SHORT[(m2 || 1) - 1];
  if (startIso === endIso) return `le ${d1} ${sm1}`;
  if (m1 === m2) return `du ${d1} au ${d2} ${sm2}`;
  return `du ${d1} ${sm1} au ${d2} ${sm2}`;
}

@Component({
  selector: 'app-seminar-calendar',
  standalone: true,
  imports: [CommonModule, FormsModule, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full min-w-0 overflow-x-hidden' },
  template: `
    <div class="w-full min-w-0 space-y-4 overflow-x-hidden" data-testid="seminar-calendar-root">
      <!-- Barre d'outils du mois : navigation + Aujourd'hui + légende simple -->
      <section
        class="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-xs flex flex-col gap-3 md:flex-row md:items-center md:justify-between min-w-0"
        data-testid="seminar-toolbar"
      >
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            (click)="previousMonth()"
            data-testid="seminar-prev-month"
            aria-label="Mois précédent"
            class="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 text-base font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">chevron_left</span>
            <span class="hidden sm:inline">Précédent</span>
          </button>

          <button
            type="button"
            (click)="goToTodayMonth()"
            data-testid="seminar-today-btn"
            class="min-h-[44px] px-4 rounded-xl border border-[#005e6a] bg-[#005e6a]/10 text-[#005e6a] hover:bg-[#005e6a]/15 text-base font-bold cursor-pointer"
          >
            Aujourd’hui
          </button>

          <button
            type="button"
            (click)="nextMonth()"
            data-testid="seminar-next-month"
            aria-label="Mois suivant"
            class="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 text-base font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <span class="hidden sm:inline">Suivant</span>
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">chevron_right</span>
          </button>

          <h2
            class="font-headline text-xl sm:text-2xl font-bold text-[#0A2540] ml-1"
            data-testid="seminar-month-label"
          >
            {{ currentMonthLabel() }}
          </h2>
        </div>

        <div class="flex flex-wrap items-center gap-3 text-sm font-semibold">
          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-950">
            <span class="w-2.5 h-2.5 rounded-full bg-emerald-700" aria-hidden="true"></span>
            Confirmée
          </span>
          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 border border-amber-300 text-amber-950">
            <span class="w-2.5 h-2.5 rounded-full bg-amber-600" aria-hidden="true"></span>
            Provisoire
          </span>
          @if (seminarService.canWritePlanning()) {
            <button
              type="button"
              (click)="openCreateForm(todayDakarIso())"
              data-testid="seminar-new-btn"
              class="min-h-[44px] px-4 rounded-xl bg-[#005e6a] text-white hover:bg-[#004c56] text-base font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">add</span>
              <span>Réserver la salle</span>
            </button>
          }
        </div>
      </section>

      <!-- Messages retour -->
      @if (seminarService.errorMessage()) {
        <div
          role="alert"
          data-testid="seminar-error-banner"
          class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-base font-semibold text-rose-950 flex items-center justify-between gap-2"
        >
          <span>{{ seminarService.errorMessage() }}</span>
          <button
            type="button"
            (click)="seminarService.clearMessages()"
            class="min-h-[36px] px-3 rounded-lg border border-rose-300 bg-white text-sm font-bold text-rose-900"
          >
            Fermer
          </button>
        </div>
      }

      @if (seminarService.successMessage()) {
        <div
          role="status"
          data-testid="seminar-success-banner"
          class="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-base font-semibold text-emerald-950 flex items-center justify-between gap-2"
        >
          <span>{{ seminarService.successMessage() }}</span>
          <button
            type="button"
            (click)="seminarService.clearMessages()"
            class="min-h-[36px] px-3 rounded-lg border border-emerald-300 bg-white text-sm font-bold text-emerald-900"
          >
            Fermer
          </button>
        </div>
      }

      <!-- VUE DESKTOP / TABLETTE (>= 768 px) : Calendrier mensuel 7 colonnes sans scroll horizontal -->
      <section
        class="hidden md:block w-full min-w-0 rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden"
        aria-label="Calendrier mensuel de la salle de séminaire"
        data-testid="seminar-desktop-calendar"
      >
        <div class="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
          @for (wd of weekdays; track wd) {
            <div class="py-2.5 px-2 text-center text-sm font-bold uppercase tracking-wider text-slate-600 min-w-0">
              {{ wd }}
            </div>
          }
        </div>

        <div class="grid grid-cols-7 divide-x divide-y divide-slate-200">
          @for (cell of calendarCells(); track cell.dateIso) {
            <button
              type="button"
              (click)="onDayClick(cell)"
              [attr.data-testid]="'seminar-day-' + cell.dateIso"
              class="min-h-[112px] p-1.5 flex flex-col justify-between text-left transition-colors min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#005e6a]"
              [class.bg-slate-50]="!cell.inCurrentMonth || cell.isPast"
              [class.opacity-65]="!cell.inCurrentMonth"
              [class.bg-white]="cell.inCurrentMonth && !cell.isPast"
              [class.hover:bg-[#f3fafe]]="cell.inCurrentMonth && !cell.booking"
              [class.ring-2]="cell.isToday"
              [class.ring-inset]="cell.isToday"
              [class.ring-[#005e6a]]="cell.isToday"
            >
              <div class="flex items-center justify-between gap-1 w-full min-w-0">
                <span
                  class="inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold shrink-0"
                  [class.bg-[#005e6a]]="cell.isToday"
                  [class.text-white]="cell.isToday"
                  [class.text-slate-400]="!cell.isToday && cell.isPast"
                  [class.text-[#0A2540]]="!cell.isToday && !cell.isPast"
                >
                  {{ cell.dayNumber }}
                </span>
                @if (cell.isToday) {
                  <span class="text-[11px] font-extrabold text-[#005e6a] truncate">Aujourd’hui</span>
                }
              </div>

              @if (cell.booking; as bk) {
                <!-- Bande continue pour les séminaires sur plusieurs jours -->
                <div
                  [attr.data-testid]="'seminar-booking-pill-' + cell.dateIso"
                  class="mt-1 px-2 py-1.5 text-xs font-bold leading-snug min-w-0 border-y"
                  [class.bg-emerald-100]="bk.status === 'CONFIRMED'"
                  [class.text-emerald-950]="bk.status === 'CONFIRMED'"
                  [class.border-emerald-400]="bk.status === 'CONFIRMED'"
                  [class.bg-amber-100]="bk.status === 'PROVISIONAL'"
                  [class.text-amber-950]="bk.status === 'PROVISIONAL'"
                  [class.border-amber-400]="bk.status === 'PROVISIONAL'"
                  [class.rounded-l-lg]="cell.isBandStart"
                  [class.border-l]="cell.isBandStart"
                  [class.-ml-1.5]="!cell.isBandStart"
                  [class.rounded-r-lg]="cell.isBandEnd"
                  [class.border-r]="cell.isBandEnd"
                  [class.-mr-1.5]="!cell.isBandEnd"
                >
                  <div class="truncate font-extrabold">{{ bk.clientName }}</div>
                  <div class="truncate text-[11px] font-semibold">
                    {{ bk.status === 'CONFIRMED' ? 'Confirmée' : 'Provisoire' }} · {{ bk.participantsCount }} pers.
                  </div>
                </div>
              } @else {
                <span
                  class="mt-auto text-xs font-medium truncate"
                  [class.text-slate-400]="cell.isPast"
                  [class.text-slate-500]="!cell.isPast"
                >
                  {{ cell.isPast ? 'Passé' : 'Libre' }}
                </span>
              }
            </button>
          }
        </div>
      </section>

      <!-- VUE MOBILE (< 768 px, dont 360 px) : Liste verticale des jours du mois -->
      <section
        class="md:hidden space-y-2 w-full min-w-0"
        aria-label="Liste des jours du mois de la salle de séminaire"
        data-testid="seminar-mobile-list"
      >
        @for (cell of currentMonthDays(); track cell.dateIso) {
          <button
            type="button"
            (click)="onDayClick(cell)"
            [attr.data-testid]="'seminar-mobile-day-' + cell.dateIso"
            class="w-full min-w-0 rounded-xl border p-3 text-left flex items-center justify-between gap-3 transition-colors"
            [class.border-[#005e6a]]="cell.isToday"
            [class.bg-[#f3fafe]]="cell.isToday && !cell.booking"
            [class.border-slate-200]="!cell.isToday && !cell.booking"
            [class.bg-slate-50]="cell.isPast && !cell.booking"
            [class.bg-white]="!cell.isPast && !cell.isToday && !cell.booking"
            [class.border-emerald-300]="cell.booking?.status === 'CONFIRMED'"
            [class.bg-emerald-50]="cell.booking?.status === 'CONFIRMED'"
            [class.border-amber-300]="cell.booking?.status === 'PROVISIONAL'"
            [class.bg-amber-50]="cell.booking?.status === 'PROVISIONAL'"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="text-base font-bold"
                  [class.text-slate-500]="cell.isPast && !cell.booking"
                  [class.text-[#0A2540]]="!cell.isPast || !!cell.booking"
                >
                  {{ cell.weekdayLabel }} {{ cell.dayNumber }}
                </span>
                @if (cell.isToday) {
                  <span class="px-2 py-0.5 rounded-full bg-[#005e6a] text-white text-xs font-bold">
                    Aujourd’hui
                  </span>
                }
              </div>

              @if (cell.booking; as bk) {
                <div class="mt-1 text-base font-extrabold text-[#0A2540] break-words">
                  {{ bk.clientName }}
                </div>
                <div class="text-sm font-semibold text-slate-700">
                  {{ bk.status === 'CONFIRMED' ? 'Confirmée' : 'Provisoire' }} · {{ bk.participantsCount }} participants
                </div>
              } @else {
                <div class="text-sm font-medium text-slate-500">
                  {{ cell.isPast ? 'Jour passé' : 'Salle libre — toucher pour réserver' }}
                </div>
              }
            </div>

            <span class="material-symbols-outlined text-slate-500 shrink-0" aria-hidden="true">
              chevron_right
            </span>
          </button>
        }
      </section>

      <!-- MODALE FORMULAIRE CRÉATION / MODIFICATION (ModalShellComponent obligatoire) -->
      <app-modal-shell
        [isOpen]="formOpen()"
        [title]="editingBookingId() ? 'Modifier la réservation de salle' : 'Réserver la salle de séminaire'"
        subtitle="Une seule salle de séminaire • Prix lus dans le catalogue des prestations"
        icon="meeting_room"
        maxWidth="760px"
        testId="seminar-form-modal"
        (closed)="closeForm()"
      >
        <div modal-body class="space-y-4 min-w-0">
          <!-- Client ou entreprise -->
          <div class="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <label for="sem-guest-search" class="block text-sm font-bold text-[#0A2540]">
              Rechercher un client / entreprise existant (facultatif)
            </label>
            <input
              id="sem-guest-search"
              type="text"
              data-testid="seminar-guest-search"
              [ngModel]="guestSearchQuery()"
              (ngModelChange)="onGuestSearchInput($event)"
              placeholder="Tapez un nom, entreprise ou téléphone…"
              class="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#0A2540]"
            />
            @if (guestResults().length > 0) {
              <div class="space-y-1.5">
                @for (g of guestResults(); track g.id) {
                  <button
                    type="button"
                    (click)="pickGuest(g)"
                    class="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-left text-sm font-semibold text-[#0A2540] hover:bg-[#f3fafe] flex items-center justify-between gap-2"
                  >
                    <span>{{ g.companyName ? g.companyName + ' (' + g.fullName + ')' : g.fullName }}</span>
                    <span class="text-slate-600">{{ g.phone || '' }}</span>
                  </button>
                }
              </div>
            }

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label for="sem-client-name" class="block text-sm font-bold text-[#0A2540] mb-1">
                  Client ou entreprise *
                </label>
                <input
                  id="sem-client-name"
                  type="text"
                  data-testid="seminar-client-name"
                  [ngModel]="clientName()"
                  (ngModelChange)="clientName.set($event)"
                  placeholder="Ex. SONATEL Thiès ou M. Diop"
                  class="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#0A2540]"
                />
              </div>
              <div>
                <label for="sem-client-phone" class="block text-sm font-bold text-[#0A2540] mb-1">
                  Téléphone (facultatif)
                </label>
                <input
                  id="sem-client-phone"
                  type="text"
                  data-testid="seminar-client-phone"
                  [ngModel]="clientPhone()"
                  (ngModelChange)="clientPhone.set($event)"
                  placeholder="+221 77 …"
                  class="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#0A2540]"
                />
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="sem-subject" class="block text-sm font-bold text-[#0A2540] mb-1">
                  Objet (facultatif)
                </label>
                <input
                  id="sem-subject"
                  type="text"
                  data-testid="seminar-subject"
                  [ngModel]="subject()"
                  (ngModelChange)="subject.set($event)"
                  placeholder="Ex. Atelier annuel"
                  class="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#0A2540]"
                />
              </div>
              <div>
                <label for="sem-ninea" class="block text-sm font-bold text-[#0A2540] mb-1">
                  NINEA entreprise (facultatif)
                </label>
                <input
                  id="sem-ninea"
                  type="text"
                  data-testid="seminar-ninea"
                  [ngModel]="billingNinea()"
                  (ngModelChange)="billingNinea.set($event)"
                  placeholder="Pour la facture d’entreprise"
                  class="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#0A2540]"
                />
              </div>
            </div>
          </div>

          <!-- Dates & participants -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label for="sem-start" class="block text-sm font-bold text-[#0A2540] mb-1">
                Date de début *
              </label>
              <input
                id="sem-start"
                type="date"
                data-testid="seminar-start-date"
                [ngModel]="startDate()"
                (ngModelChange)="onStartDateChange($event)"
                class="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#0A2540]"
              />
            </div>
            <div>
              <label for="sem-end" class="block text-sm font-bold text-[#0A2540] mb-1">
                Date de fin *
              </label>
              <input
                id="sem-end"
                type="date"
                data-testid="seminar-end-date"
                [min]="startDate()"
                [ngModel]="endDate()"
                (ngModelChange)="onEndDateChange($event)"
                class="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#0A2540]"
              />
            </div>
            <div>
              <label for="sem-participants" class="block text-sm font-bold text-[#0A2540] mb-1">
                Participants *
              </label>
              <input
                id="sem-participants"
                type="number"
                min="1"
                max="500"
                step="1"
                data-testid="seminar-participants"
                [ngModel]="participantsCount()"
                (ngModelChange)="onParticipantsChange($event)"
                class="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-[#0A2540]"
              />
            </div>
          </div>

          <!-- Pause-café & Pause déjeuner -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span class="block text-sm font-bold text-[#0A2540] mb-1.5">
                Pause-café (chaque jour)
              </span>
              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="seminar-coffee-yes"
                  (click)="onCoffeeChange(true)"
                  class="min-h-[44px] rounded-xl border text-base font-bold cursor-pointer"
                  [class.bg-[#005e6a]]="coffeeBreak()"
                  [class.text-white]="coffeeBreak()"
                  [class.border-[#005e6a]]="coffeeBreak()"
                  [class.bg-white]="!coffeeBreak()"
                  [class.text-slate-700]="!coffeeBreak()"
                  [class.border-slate-300]="!coffeeBreak()"
                >
                  Oui
                </button>
                <button
                  type="button"
                  data-testid="seminar-coffee-no"
                  (click)="onCoffeeChange(false)"
                  class="min-h-[44px] rounded-xl border text-base font-bold cursor-pointer"
                  [class.bg-[#005e6a]]="!coffeeBreak()"
                  [class.text-white]="!coffeeBreak()"
                  [class.border-[#005e6a]]="!coffeeBreak()"
                  [class.bg-white]="coffeeBreak()"
                  [class.text-slate-700]="coffeeBreak()"
                  [class.border-slate-300]="coffeeBreak()"
                >
                  Non
                </button>
              </div>
            </div>

            <div>
              <span class="block text-sm font-bold text-[#0A2540] mb-1.5">
                Pause déjeuner (chaque jour)
              </span>
              <div class="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  data-testid="seminar-lunch-NONE"
                  (click)="onLunchChange('NONE')"
                  class="min-h-[44px] px-2 rounded-xl border text-sm font-bold cursor-pointer"
                  [class.bg-[#005e6a]]="lunchOption() === 'NONE'"
                  [class.text-white]="lunchOption() === 'NONE'"
                  [class.border-[#005e6a]]="lunchOption() === 'NONE'"
                  [class.bg-white]="lunchOption() !== 'NONE'"
                  [class.text-slate-700]="lunchOption() !== 'NONE'"
                  [class.border-slate-300]="lunchOption() !== 'NONE'"
                >
                  Aucune
                </button>
                <button
                  type="button"
                  data-testid="seminar-lunch-MENU_1_PLAT"
                  (click)="onLunchChange('MENU_1_PLAT')"
                  class="min-h-[44px] px-2 rounded-xl border text-sm font-bold cursor-pointer"
                  [class.bg-[#005e6a]]="lunchOption() === 'MENU_1_PLAT'"
                  [class.text-white]="lunchOption() === 'MENU_1_PLAT'"
                  [class.border-[#005e6a]]="lunchOption() === 'MENU_1_PLAT'"
                  [class.bg-white]="lunchOption() !== 'MENU_1_PLAT'"
                  [class.text-slate-700]="lunchOption() !== 'MENU_1_PLAT'"
                  [class.border-slate-300]="lunchOption() !== 'MENU_1_PLAT'"
                >
                  Menu 1 plat
                </button>
                <button
                  type="button"
                  data-testid="seminar-lunch-BUFFET_2_PLATS"
                  (click)="onLunchChange('BUFFET_2_PLATS')"
                  class="min-h-[44px] px-2 rounded-xl border text-sm font-bold cursor-pointer"
                  [class.bg-[#005e6a]]="lunchOption() === 'BUFFET_2_PLATS'"
                  [class.text-white]="lunchOption() === 'BUFFET_2_PLATS'"
                  [class.border-[#005e6a]]="lunchOption() === 'BUFFET_2_PLATS'"
                  [class.bg-white]="lunchOption() !== 'BUFFET_2_PLATS'"
                  [class.text-slate-700]="lunchOption() !== 'BUFFET_2_PLATS'"
                  [class.border-slate-300]="lunchOption() !== 'BUFFET_2_PLATS'"
                >
                  Buffet 2 plats
                </button>
              </div>
            </div>
          </div>

          <!-- État initial (uniquement à la création) -->
          @if (!editingBookingId()) {
            <div>
              <span class="block text-sm font-bold text-[#0A2540] mb-1.5">État de la réservation</span>
              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="seminar-status-PROVISIONAL"
                  (click)="initialStatus.set('PROVISIONAL')"
                  class="min-h-[44px] rounded-xl border text-base font-bold cursor-pointer"
                  [class.bg-amber-600]="initialStatus() === 'PROVISIONAL'"
                  [class.text-white]="initialStatus() === 'PROVISIONAL'"
                  [class.border-amber-600]="initialStatus() === 'PROVISIONAL'"
                  [class.bg-white]="initialStatus() !== 'PROVISIONAL'"
                  [class.text-slate-700]="initialStatus() !== 'PROVISIONAL'"
                  [class.border-slate-300]="initialStatus() !== 'PROVISIONAL'"
                >
                  Provisoire
                </button>
                <button
                  type="button"
                  data-testid="seminar-status-CONFIRMED"
                  (click)="initialStatus.set('CONFIRMED')"
                  class="min-h-[44px] rounded-xl border text-base font-bold cursor-pointer"
                  [class.bg-emerald-700]="initialStatus() === 'CONFIRMED'"
                  [class.text-white]="initialStatus() === 'CONFIRMED'"
                  [class.border-emerald-700]="initialStatus() === 'CONFIRMED'"
                  [class.bg-white]="initialStatus() !== 'CONFIRMED'"
                  [class.text-slate-700]="initialStatus() !== 'CONFIRMED'"
                  [class.border-slate-300]="initialStatus() !== 'CONFIRMED'"
                >
                  Confirmée
                </button>
              </div>
            </div>
          }

          <!-- Alerte chevauchement immédiate -->
          @if (conflictErrorMessage(); as conflictMsg) {
            <div
              role="alert"
              data-testid="seminar-conflict-alert"
              class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-base font-bold text-rose-950"
            >
              {{ conflictMsg }}
            </div>
          }

          <!-- Ligne de prix en direct (uniquement si droit Voir les montants) -->
          @if (seminarService.canViewAmounts() && livePriceSummaryLine(); as priceLine) {
            <div
              data-testid="seminar-price-summary-line"
              class="rounded-xl border border-teal-300 bg-teal-50 px-4 py-3 text-base font-bold text-teal-950"
            >
              {{ priceLine }}
            </div>
          }

          <!-- Surcharge manuelle DIRECTION uniquement -->
          @if (seminarService.isDirector()) {
            <div class="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-2.5" data-testid="seminar-director-override-box">
              <label class="flex items-center gap-2 text-sm font-bold text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  [ngModel]="useDirectorOverride()"
                  (ngModelChange)="useDirectorOverride.set($event)"
                  data-testid="seminar-override-checkbox"
                  class="w-4 h-4 accent-[#005e6a]"
                />
                <span>Fixer un prix total manuel (Direction uniquement)</span>
              </label>
              @if (useDirectorOverride()) {
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label for="sem-override-total" class="block text-xs font-bold text-amber-950 mb-1">
                      Montant total (FCFA entier)
                    </label>
                    <input
                      id="sem-override-total"
                      type="number"
                      min="1"
                      step="1"
                      data-testid="seminar-override-total"
                      [ngModel]="overrideTotalFcfa()"
                      (ngModelChange)="overrideTotalFcfa.set($event)"
                      class="min-h-[42px] w-full rounded-lg border border-amber-400 bg-white px-3 text-base font-bold text-[#0A2540]"
                    />
                  </div>
                  <div>
                    <label for="sem-override-reason" class="block text-xs font-bold text-amber-950 mb-1">
                      Motif obligatoire
                    </label>
                    <input
                      id="sem-override-reason"
                      type="text"
                      data-testid="seminar-override-reason"
                      [ngModel]="overrideReason()"
                      (ngModelChange)="overrideReason.set($event)"
                      placeholder="Ex. Remise partenaire institutionnel"
                      class="min-h-[42px] w-full rounded-lg border border-amber-400 bg-white px-3 text-sm text-[#0A2540]"
                    />
                  </div>
                </div>
              }
            </div>
          }

          @if (formLocalError()) {
            <div role="alert" class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-950">
              {{ formLocalError() }}
            </div>
          }
        </div>

        <div modal-footer class="w-full flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            (click)="closeForm()"
            class="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-800 text-base font-semibold cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            data-testid="seminar-submit-btn"
            [disabled]="!canSubmitForm() || seminarService.saving()"
            (click)="submitForm()"
            class="min-h-[44px] px-5 rounded-xl bg-[#005e6a] text-white hover:bg-[#004c56] disabled:opacity-45 disabled:cursor-not-allowed text-base font-bold cursor-pointer"
          >
            {{ seminarService.saving() ? 'Enregistrement…' : (editingBookingId() ? 'Enregistrer les modifications' : 'Enregistrer la réservation') }}
          </button>
        </div>
      </app-modal-shell>

      <!-- MODALE DÉTAIL D'UNE RÉSERVATION (tous boutons directement visibles, aucun menu caché) -->
      <app-modal-shell
        [isOpen]="!!selectedBooking()"
        [title]="selectedBooking()?.clientName || 'Détail du séminaire'"
        [subtitle]="detailPeriodLabel()"
        icon="event_note"
        maxWidth="680px"
        testId="seminar-detail-modal"
        (closed)="closeDetail()"
      >
        <div modal-body class="space-y-4 min-w-0">
          @if (selectedBooking(); as bk) {
            <div class="flex flex-wrap items-center gap-2">
              <span
                data-testid="seminar-detail-status"
                class="inline-flex items-center rounded-full px-3 py-1 text-sm font-extrabold"
                [class.bg-emerald-100]="bk.status === 'CONFIRMED'"
                [class.text-emerald-950]="bk.status === 'CONFIRMED'"
                [class.bg-amber-100]="bk.status === 'PROVISIONAL'"
                [class.text-amber-950]="bk.status === 'PROVISIONAL'"
                [class.bg-rose-100]="bk.status === 'CANCELLED'"
                [class.text-rose-950]="bk.status === 'CANCELLED'"
              >
                {{ bk.status === 'CONFIRMED' ? 'Confirmée' : bk.status === 'PROVISIONAL' ? 'Provisoire' : 'Annulée' }}
              </span>
              @if (bk.invoiceId) {
                <span class="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-sm font-bold text-slate-800">
                  Facturée {{ bk.invoiceNumber ? '(' + bk.invoiceNumber + ')' : '' }}
                </span>
              }
            </div>

            <dl class="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-base">
              <div>
                <dt class="text-xs font-bold uppercase text-slate-500">Client / Entreprise</dt>
                <dd class="font-bold text-[#0A2540]">{{ bk.clientName }}</dd>
              </div>
              @if (bk.clientPhone) {
                <div>
                  <dt class="text-xs font-bold uppercase text-slate-500">Téléphone</dt>
                  <dd class="font-semibold text-[#0A2540]">{{ bk.clientPhone }}</dd>
                </div>
              }
              <div>
                <dt class="text-xs font-bold uppercase text-slate-500">Période</dt>
                <dd class="font-bold text-[#0A2540]">{{ bk.startDate }} → {{ bk.endDate }} ({{ bk.daysCount }} {{ bk.daysCount > 1 ? 'jours' : 'jour' }})</dd>
              </div>
              <div>
                <dt class="text-xs font-bold uppercase text-slate-500">Participants</dt>
                <dd class="font-bold text-[#0A2540]">{{ bk.participantsCount }} personnes</dd>
              </div>
              <div>
                <dt class="text-xs font-bold uppercase text-slate-500">Pause-café</dt>
                <dd class="font-semibold text-[#0A2540]">{{ bk.coffeeBreak ? 'Oui (chaque jour)' : 'Non' }}</dd>
              </div>
              <div>
                <dt class="text-xs font-bold uppercase text-slate-500">Pause déjeuner</dt>
                <dd class="font-semibold text-[#0A2540]">{{ lunchLabel(bk.lunchOption) }}</dd>
              </div>
              @if (bk.subject) {
                <div class="sm:col-span-2">
                  <dt class="text-xs font-bold uppercase text-slate-500">Objet</dt>
                  <dd class="font-semibold text-[#0A2540]">{{ bk.subject }}</dd>
                </div>
              }
            </dl>

            @if (seminarService.canViewAmounts() && bk.priceSummaryLine) {
              <div
                data-testid="seminar-detail-price"
                class="rounded-xl border border-teal-300 bg-teal-50 px-4 py-3 text-base font-bold text-teal-950"
              >
                {{ bk.priceSummaryLine }}
              </div>
            }

            <!-- Zone motif d'annulation -->
            @if (showCancelBox()) {
              <div class="rounded-xl border border-rose-300 bg-rose-50 p-3.5 space-y-2.5" data-testid="seminar-cancel-box">
                <label for="sem-cancel-reason" class="block text-sm font-bold text-rose-950">
                  Motif d’annulation obligatoire
                </label>
                <input
                  id="sem-cancel-reason"
                  type="text"
                  data-testid="seminar-cancel-reason"
                  [ngModel]="cancelReason()"
                  (ngModelChange)="cancelReason.set($event)"
                  placeholder="Ex. Report demandé par le client"
                  class="min-h-[44px] w-full rounded-xl border border-rose-300 bg-white px-3 text-base text-[#0A2540]"
                />
                <div class="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="seminar-confirm-cancel-btn"
                    [disabled]="seminarService.saving() || cancelReason().trim().length < 3"
                    (click)="submitCancel(bk)"
                    class="min-h-[44px] px-4 rounded-xl bg-rose-700 text-white hover:bg-rose-800 disabled:opacity-45 text-base font-bold cursor-pointer"
                  >
                    Confirmer l’annulation
                  </button>
                  <button
                    type="button"
                    (click)="showCancelBox.set(false)"
                    class="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-base font-semibold cursor-pointer"
                  >
                    Retour
                  </button>
                </div>
              </div>
            }
          }
        </div>

        <div modal-footer class="w-full flex flex-wrap items-center justify-between gap-2">
          @if (selectedBooking(); as bk) {
            <div class="flex flex-wrap items-center gap-2">
              @if (seminarService.canWritePlanning() && bk.status !== 'CANCELLED' && !bk.invoiceId) {
                <button
                  type="button"
                  data-testid="seminar-btn-edit"
                  (click)="openEditForm(bk)"
                  class="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-[#0A2540] hover:bg-slate-50 text-base font-bold cursor-pointer"
                >
                  Modifier
                </button>
              }
              @if (seminarService.canWritePlanning() && bk.status === 'PROVISIONAL') {
                <button
                  type="button"
                  data-testid="seminar-btn-confirm"
                  [disabled]="seminarService.saving()"
                  (click)="confirmSelected(bk)"
                  class="min-h-[44px] px-4 rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 text-base font-bold cursor-pointer"
                >
                  Confirmer
                </button>
              }
              @if (seminarService.canWritePlanning() && bk.status !== 'CANCELLED' && !bk.invoiceId) {
                <button
                  type="button"
                  data-testid="seminar-btn-cancel"
                  (click)="showCancelBox.set(true)"
                  class="min-h-[44px] px-4 rounded-xl border border-rose-600 bg-white text-rose-800 hover:bg-rose-50 text-base font-bold cursor-pointer"
                >
                  Annuler la réservation
                </button>
              }
              @if (bk.invoiceId) {
                <button
                  type="button"
                  data-testid="seminar-btn-open-invoice"
                  (click)="openInvoice(bk.invoiceId)"
                  class="min-h-[44px] px-4 rounded-xl bg-[#005e6a] text-white hover:bg-[#004c56] text-base font-bold cursor-pointer"
                >
                  Voir la facture
                </button>
              } @else if (canInvoiceBooking(bk)) {
                <button
                  type="button"
                  data-testid="seminar-btn-invoice"
                  [disabled]="seminarService.saving()"
                  (click)="invoiceBooking(bk)"
                  class="min-h-[44px] px-4 rounded-xl bg-[#005e6a] text-white hover:bg-[#004c56] text-base font-bold cursor-pointer"
                >
                  Facturer
                </button>
              }
            </div>

            <button
              type="button"
              (click)="closeDetail()"
              class="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-base font-semibold cursor-pointer"
            >
              Fermer
            </button>
          }
        </div>
      </app-modal-shell>
    </div>
  `,
})
export class SeminarCalendarComponent implements OnInit {
  readonly seminarService: SeminarService;
  private readonly router: Router | null;

  constructor(seminarService?: SeminarService, router?: Router) {
    this.seminarService = seminarService ?? inject(SeminarService);
    let injectedRouter: Router | null = null;
    if (!router) {
      try {
        injectedRouter = inject(Router, { optional: true });
      } catch {
        injectedRouter = null;
      }
    }
    this.router = router ?? injectedRouter;
  }

  readonly weekdays = FRENCH_WEEKDAYS_SHORT;
  readonly todayDakarIso = signal<string>(aujourdhuiDakarIso());
  readonly currentYear = signal<number>(Number(this.todayDakarIso().slice(0, 4)));
  readonly currentMonth = signal<number>(Number(this.todayDakarIso().slice(5, 7))); // 1..12

  // Modales
  readonly formOpen = signal<boolean>(false);
  readonly editingBookingId = signal<string | null>(null);
  readonly selectedBooking = signal<SeminarBookingDto | null>(null);
  readonly showCancelBox = signal<boolean>(false);
  readonly cancelReason = signal<string>('');

  // Champs formulaire
  readonly guestSearchQuery = signal<string>('');
  readonly guestResults = signal<SeminarGuestOption[]>([]);
  readonly selectedGuestId = signal<string | null>(null);
  readonly clientName = signal<string>('');
  readonly clientPhone = signal<string>('');
  readonly billingNinea = signal<string>('');
  readonly subject = signal<string>('');
  readonly startDate = signal<string>(this.todayDakarIso());
  readonly endDate = signal<string>(this.todayDakarIso());
  readonly participantsCount = signal<number>(20);
  readonly coffeeBreak = signal<boolean>(true);
  readonly lunchOption = signal<SeminarLunchOption>('MENU_1_PLAT');
  readonly initialStatus = signal<'PROVISIONAL' | 'CONFIRMED'>('PROVISIONAL');
  readonly useDirectorOverride = signal<boolean>(false);
  readonly overrideTotalFcfa = signal<number | string>('');
  readonly overrideReason = signal<string>('');
  readonly formLocalError = signal<string | null>(null);
  readonly liveQuote = signal<SeminarQuoteResponseDto | null>(null);

  private guestDebounce: ReturnType<typeof setTimeout> | null = null;

  readonly currentMonthIso = computed(() => {
    const y = this.currentYear();
    const m = String(this.currentMonth()).padStart(2, '0');
    return `${y}-${m}`;
  });

  readonly currentMonthLabel = computed(
    () => `${FRENCH_MONTHS[this.currentMonth() - 1]} ${this.currentYear()}`,
  );

  readonly calendarCells = computed<CalendarDayCell[]>(() => {
    const year = this.currentYear();
    const month = this.currentMonth(); // 1..12
    const today = this.todayDakarIso();
    const activeBookings = this.seminarService
      .bookings()
      .filter((b) => b.status === 'PROVISIONAL' || b.status === 'CONFIRMED');

    const findBooking = (iso: string): SeminarBookingDto | null =>
      activeBookings.find((b) => b.startDate <= iso && b.endDate >= iso) ?? null;

    const firstDay = new Date(Date.UTC(year, month - 1, 1));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    // Lundi = 0 .. Dimanche = 6
    const startOffset = (firstDay.getUTCDay() + 6) % 7;
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    const cells: CalendarDayCell[] = [];
    for (let idx = 0; idx < totalCells; idx++) {
      const date = new Date(Date.UTC(year, month - 1, 1 - startOffset + idx));
      const iso = date.toISOString().slice(0, 10);
      const inCurrentMonth = date.getUTCMonth() === month - 1 && date.getUTCFullYear() === year;
      const wdIdx = (date.getUTCDay() + 6) % 7;
      const booking = findBooking(iso);
      const isBandStart = Boolean(booking && booking.startDate === iso);
      const isBandEnd = Boolean(booking && booking.endDate === iso);

      cells.push({
        dateIso: iso,
        dayNumber: date.getUTCDate(),
        weekdayLabel: FRENCH_WEEKDAYS_SHORT[wdIdx],
        inCurrentMonth,
        isToday: iso === today,
        isPast: iso < today,
        booking,
        isBandStart,
        isBandEnd,
        isBandMiddle: Boolean(booking && !isBandStart && !isBandEnd),
      });
    }
    return cells;
  });

  readonly currentMonthDays = computed<CalendarDayCell[]>(() =>
    this.calendarCells().filter((c) => c.inCurrentMonth),
  );

  readonly daysCount = computed<number>(() => {
    const s = this.startDate();
    const e = this.endDate();
    if (!s || !e || e < s) return 0;
    const ds = Date.parse(`${s}T00:00:00Z`);
    const de = Date.parse(`${e}T00:00:00Z`);
    if (Number.isNaN(ds) || Number.isNaN(de) || de < ds) return 0;
    return Math.round((de - ds) / 86_400_000) + 1;
  });

  /** Détection immédiate de chevauchement (locale + confirmée par le devis serveur) */
  readonly conflictErrorMessage = computed<string | null>(() => {
    const s = this.startDate();
    const e = this.endDate();
    if (!s || !e || e < s) return null;

    const quote = this.liveQuote();
    if (quote && !quote.available && quote.conflictMessage) {
      return quote.conflictMessage;
    }

    const editId = this.editingBookingId();
    const overlap = this.seminarService
      .bookings()
      .find(
        (b) =>
          (b.status === 'PROVISIONAL' || b.status === 'CONFIRMED') &&
          b.id !== editId &&
          b.startDate <= e &&
          b.endDate >= s,
      );
    if (overlap) {
      return `La salle est déjà réservée ${formatShortFrPeriod(overlap.startDate, overlap.endDate)} par ${overlap.clientName}.`;
    }
    return null;
  });

  readonly livePriceSummaryLine = computed<string | null>(() => {
    if (!this.seminarService.canViewAmounts()) return null;
    const days = this.daysCount();
    const participants = Math.max(1, Math.round(Number(this.participantsCount()) || 0));
    if (days <= 0) return null;

    if (this.seminarService.isDirector() && this.useDirectorOverride()) {
      const manual = Math.round(Number(this.overrideTotalFcfa()) || 0);
      if (manual > 0) {
        return `Prix fixé par la direction : ${formatSpaceNumber(manual)} FCFA pour ${days} ${days > 1 ? 'jours' : 'jour'}`;
      }
      return null;
    }

    const quote = this.liveQuote();
    if (quote?.breakdown?.summaryLine) {
      return quote.breakdown.summaryLine;
    }

    const prices = this.seminarService.catalogPrices();
    if (!prices.roomPriceFcfa) return null;
    const room = prices.roomPriceFcfa;
    const parts = [`Salle ${formatSpaceNumber(room)}`];
    let daily = room;

    if (this.coffeeBreak() && prices.coffeePriceFcfa) {
      daily += prices.coffeePriceFcfa * participants;
      parts.push(`café ${participants} x ${formatSpaceNumber(prices.coffeePriceFcfa)}`);
    }
    if (this.lunchOption() === 'MENU_1_PLAT' && prices.lunchMenuPriceFcfa) {
      daily += prices.lunchMenuPriceFcfa * participants;
      parts.push(`déjeuner ${participants} x ${formatSpaceNumber(prices.lunchMenuPriceFcfa)}`);
    } else if (this.lunchOption() === 'BUFFET_2_PLATS' && prices.lunchBuffetPriceFcfa) {
      daily += prices.lunchBuffetPriceFcfa * participants;
      parts.push(`déjeuner ${participants} x ${formatSpaceNumber(prices.lunchBuffetPriceFcfa)}`);
    }

    const total = daily * days;
    const daysWord = days > 1 ? `${days} jours` : '1 jour';
    return `${parts.join(' + ')} = ${formatSpaceNumber(daily)} FCFA par jour, ${daysWord} : ${formatSpaceNumber(total)} FCFA`;
  });

  readonly canSubmitForm = computed<boolean>(() => {
    if (this.conflictErrorMessage()) return false;
    if (this.clientName().trim().length < 2) return false;
    if (this.daysCount() < 1) return false;
    const p = Math.round(Number(this.participantsCount()) || 0);
    if (p < 1 || p > 500) return false;
    if (this.seminarService.isDirector() && this.useDirectorOverride()) {
      const m = Math.round(Number(this.overrideTotalFcfa()) || 0);
      if (m <= 0 || this.overrideReason().trim().length < 3) return false;
    }
    return true;
  });

  readonly detailPeriodLabel = computed(() => {
    const bk = this.selectedBooking();
    if (!bk) return '';
    return `${bk.startDate} → ${bk.endDate} · ${bk.participantsCount} participants`;
  });

  ngOnInit(): void {
    void this.seminarService.loadCatalog();
    void this.seminarService.loadMonth(this.currentMonthIso());
  }

  previousMonth(): void {
    let m = this.currentMonth() - 1;
    let y = this.currentYear();
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    this.currentYear.set(y);
    this.currentMonth.set(m);
    void this.seminarService.loadMonth(this.currentMonthIso());
  }

  nextMonth(): void {
    let m = this.currentMonth() + 1;
    let y = this.currentYear();
    if (m > 12) {
      m = 1;
      y += 1;
    }
    this.currentYear.set(y);
    this.currentMonth.set(m);
    void this.seminarService.loadMonth(this.currentMonthIso());
  }

  goToTodayMonth(): void {
    const today = aujourdhuiDakarIso();
    this.todayDakarIso.set(today);
    this.currentYear.set(Number(today.slice(0, 4)));
    this.currentMonth.set(Number(today.slice(5, 7)));
    void this.seminarService.loadMonth(this.currentMonthIso());
  }

  onDayClick(cell: CalendarDayCell): void {
    this.seminarService.clearMessages();
    if (cell.booking) {
      this.selectedBooking.set(cell.booking);
      this.showCancelBox.set(false);
      this.cancelReason.set('');
      return;
    }
    if (!this.seminarService.canWritePlanning()) return;
    this.openCreateForm(cell.dateIso);
  }

  openCreateForm(dayIso: string): void {
    this.editingBookingId.set(null);
    this.selectedGuestId.set(null);
    this.guestSearchQuery.set('');
    this.guestResults.set([]);
    this.clientName.set('');
    this.clientPhone.set('');
    this.billingNinea.set('');
    this.subject.set('');
    this.startDate.set(dayIso);
    this.endDate.set(dayIso);
    this.participantsCount.set(20);
    this.coffeeBreak.set(true);
    this.lunchOption.set('MENU_1_PLAT');
    this.initialStatus.set('PROVISIONAL');
    this.useDirectorOverride.set(false);
    this.overrideTotalFcfa.set('');
    this.overrideReason.set('');
    this.formLocalError.set(null);
    this.liveQuote.set(null);
    this.formOpen.set(true);
    void this.refreshQuote();
  }

  openEditForm(bk: SeminarBookingDto): void {
    this.selectedBooking.set(null);
    this.editingBookingId.set(bk.id);
    this.selectedGuestId.set(bk.guestId);
    this.guestSearchQuery.set('');
    this.guestResults.set([]);
    this.clientName.set(bk.clientName);
    this.clientPhone.set(bk.clientPhone || '');
    this.billingNinea.set(bk.billingNinea || '');
    this.subject.set(bk.subject || '');
    this.startDate.set(bk.startDate);
    this.endDate.set(bk.endDate);
    this.participantsCount.set(bk.participantsCount);
    this.coffeeBreak.set(bk.coffeeBreak);
    this.lunchOption.set(bk.lunchOption);
    this.useDirectorOverride.set(bk.priceOverriddenByDirector);
    this.overrideTotalFcfa.set(bk.priceOverriddenByDirector && bk.totalFcfa ? bk.totalFcfa : '');
    this.overrideReason.set(bk.priceOverrideReason || '');
    this.formLocalError.set(null);
    this.liveQuote.set(null);
    this.formOpen.set(true);
    void this.refreshQuote();
  }

  closeForm(): void {
    this.formOpen.set(false);
  }

  closeDetail(): void {
    this.selectedBooking.set(null);
    this.showCancelBox.set(false);
    this.cancelReason.set('');
  }

  onGuestSearchInput(val: string): void {
    this.guestSearchQuery.set(val);
    if (this.guestDebounce) clearTimeout(this.guestDebounce);
    if (val.trim().length < 2) {
      this.guestResults.set([]);
      return;
    }
    this.guestDebounce = setTimeout(async () => {
      const list = await this.seminarService.searchGuests(val);
      this.guestResults.set(list);
    }, 220);
  }

  pickGuest(g: SeminarGuestOption): void {
    this.selectedGuestId.set(g.id);
    this.clientName.set(g.companyName || g.fullName);
    if (g.phone) this.clientPhone.set(g.phone);
    this.guestResults.set([]);
    this.guestSearchQuery.set('');
  }

  onStartDateChange(val: string): void {
    this.startDate.set(val);
    if (this.endDate() < val) {
      this.endDate.set(val);
    }
    void this.refreshQuote();
  }

  onEndDateChange(val: string): void {
    this.endDate.set(val);
    void this.refreshQuote();
  }

  onParticipantsChange(val: number | string): void {
    this.participantsCount.set(Math.max(1, Math.round(Number(val) || 1)));
    void this.refreshQuote();
  }

  onCoffeeChange(val: boolean): void {
    this.coffeeBreak.set(val);
    void this.refreshQuote();
  }

  onLunchChange(val: SeminarLunchOption): void {
    this.lunchOption.set(val);
    void this.refreshQuote();
  }

  private async refreshQuote(): Promise<void> {
    if (this.daysCount() < 1) {
      this.liveQuote.set(null);
      return;
    }
    const q = await this.seminarService.fetchQuote({
      startDate: this.startDate(),
      endDate: this.endDate(),
      participantsCount: this.participantsCount(),
      coffeeBreak: this.coffeeBreak(),
      lunchOption: this.lunchOption(),
      excludeBookingId: this.editingBookingId() ?? undefined,
    });
    this.liveQuote.set(q);
  }

  async submitForm(): Promise<void> {
    if (!this.canSubmitForm()) return;
    this.formLocalError.set(null);

    const common = {
      ...(this.selectedGuestId() ? { guestId: this.selectedGuestId()! } : {}),
      clientName: this.clientName().trim(),
      clientPhone: this.clientPhone().trim() || undefined,
      billingNinea: this.billingNinea().trim() || undefined,
      subject: this.subject().trim() || undefined,
      startDate: this.startDate(),
      endDate: this.endDate(),
      participantsCount: Math.max(1, Math.round(Number(this.participantsCount()))),
      coffeeBreak: this.coffeeBreak(),
      lunchOption: this.lunchOption(),
      ...(this.seminarService.isDirector() && this.useDirectorOverride()
        ? {
            overrideTotalFcfa: Math.round(Number(this.overrideTotalFcfa())),
            priceOverrideReason: this.overrideReason().trim(),
          }
        : {}),
    };

    const editId = this.editingBookingId();
    const res = editId
      ? await this.seminarService.updateBooking(editId, common)
      : await this.seminarService.createBooking({
          ...common,
          status: this.initialStatus(),
        });

    if (res.ok) {
      this.formOpen.set(false);
      await this.seminarService.loadMonth(this.currentMonthIso());
    } else {
      this.formLocalError.set(res.error || 'Opération impossible.');
    }
  }

  async confirmSelected(bk: SeminarBookingDto): Promise<void> {
    const res = await this.seminarService.confirmBooking(bk.id);
    if (res.ok && res.booking) {
      this.selectedBooking.set(res.booking);
    }
  }

  async submitCancel(bk: SeminarBookingDto): Promise<void> {
    const reason = this.cancelReason().trim();
    if (reason.length < 3) return;
    const res = await this.seminarService.cancelBooking(bk.id, reason);
    if (res.ok) {
      this.closeDetail();
    }
  }

  canInvoiceBooking(bk: SeminarBookingDto): boolean {
    return (
      this.seminarService.canWritePlanning() &&
      bk.status === 'CONFIRMED' &&
      !bk.invoiceId &&
      bk.endDate <= this.todayDakarIso()
    );
  }

  async invoiceBooking(bk: SeminarBookingDto): Promise<void> {
    const res = await this.seminarService.invoiceBooking(bk.id);
    if (res.ok && res.invoiceId) {
      if (res.booking) {
        this.selectedBooking.set(res.booking);
      }
      this.openInvoice(res.invoiceId);
    }
  }

  openInvoice(invoiceId: string): void {
    this.closeDetail();
    void this.router?.navigate(['/facturation', invoiceId]);
  }

  lunchLabel(opt: SeminarLunchOption): string {
    switch (opt) {
      case 'MENU_1_PLAT':
        return 'Menu 1 plat';
      case 'BUFFET_2_PLATS':
        return 'Buffet 2 plats';
      default:
        return 'Aucune';
    }
  }
}
