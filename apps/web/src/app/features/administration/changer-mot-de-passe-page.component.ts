import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import {
  AuthBackdropComponent,
  PublicHotelIdentity,
  fetchPublicHotelIdentity,
} from '../connexion/auth-backdrop.component';

@Component({
  selector: 'app-changer-mot-de-passe-page',
  standalone: true,
  imports: [CommonModule, AuthBackdropComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-backdrop #backdrop>
      <section
        aria-labelledby="change-password-heading"
        class="w-full max-w-[420px] rounded-2xl bg-surface-container-lowest border border-outline-variant/60 shadow-xl p-6 sm:p-8 flex flex-col gap-5 text-on-surface"
      >
        <header class="flex items-center gap-3.5">
          <div class="w-12 h-12 rounded-full bg-[#e6f3f4] p-0.5 ring-1 ring-primary/25 flex items-center justify-center shadow-sm shrink-0 overflow-hidden">
            <img
              src="/assets/images/logo-residence-blue.webp"
              alt="Logo de l’établissement"
              width="48"
              height="48"
              data-testid="change-password-brand-logo"
              class="h-full w-full rounded-full object-cover block"
            />
          </div>
          <div class="min-w-0 flex-1">
            @if (hotelName()) {
              <p class="font-headline-sm text-lg font-bold text-primary tracking-tight leading-snug truncate">
                {{ hotelName() }}
              </p>
            }
            @if (hotelTagline()) {
              <p class="font-body-sm text-xs text-on-surface-variant leading-snug truncate">
                {{ hotelTagline() }}
              </p>
            }
          </div>
        </header>

        <div class="space-y-1.5">
          <p class="text-sm font-semibold text-primary">Première connexion</p>
          <h1 id="change-password-heading" class="font-serif text-[26px] leading-tight font-bold text-on-surface">
            Choisissez votre mot de passe personnel
          </h1>
          <p class="text-sm text-on-surface-variant leading-snug">
            Remplacez le mot de passe provisoire par un mot de passe que vous seul connaissez (10 caractères minimum).
          </p>
        </div>

        @if (errorMessage()) {
          <div
            role="alert"
            data-testid="initial-password-error"
            class="rounded-xl border border-error/40 bg-error-container/70 px-4 py-3 text-sm font-semibold text-on-error-container flex items-start gap-2"
          >
            <svg class="w-5 h-5 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
            </svg>
            <span>{{ errorMessage() }}</span>
          </div>
        }

        <form (submit)="handleSubmit($event)" class="flex flex-col gap-4">
          <div class="flex flex-col gap-1.5">
            <label for="new-initial-pwd" class="text-sm font-semibold text-on-surface">
              Nouveau mot de passe
            </label>
            <div class="relative flex items-center">
              <input
                id="new-initial-pwd"
                data-testid="initial-password-new"
                [type]="showNew() ? 'text' : 'password'"
                [value]="newPassword()"
                (input)="newPassword.set($any($event.target).value)"
                placeholder="Au moins 10 caractères"
                autocomplete="new-password"
                autofocus
                required
                class="h-14 w-full rounded-xl border border-outline-variant bg-surface-container-low pl-4 pr-14 text-[18px] text-on-surface outline-none focus:bg-surface-container-lowest focus:border-primary focus:ring-2 focus:ring-primary/25"
              />
              <button
                type="button"
                (click)="showNew.update((v) => !v)"
                aria-label="Afficher ou masquer le nouveau mot de passe"
                class="absolute right-1.5 min-w-[44px] min-h-[44px] rounded-lg text-on-surface-variant hover:text-on-surface flex items-center justify-center cursor-pointer"
              >
                @if (showNew()) {
                  <svg class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.804 11.804 0 001 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z" />
                  </svg>
                } @else {
                  <svg class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" />
                  </svg>
                }
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <label for="confirm-initial-pwd" class="text-sm font-semibold text-on-surface">
              Confirmez le nouveau mot de passe
            </label>
            <div class="relative flex items-center">
              <input
                id="confirm-initial-pwd"
                data-testid="initial-password-confirm"
                [type]="showConfirm() ? 'text' : 'password'"
                [value]="confirmPassword()"
                (input)="confirmPassword.set($any($event.target).value)"
                placeholder="Retapez le même mot de passe"
                autocomplete="new-password"
                required
                class="h-14 w-full rounded-xl border border-outline-variant bg-surface-container-low pl-4 pr-14 text-[18px] text-on-surface outline-none focus:bg-surface-container-lowest focus:border-primary focus:ring-2 focus:ring-primary/25"
              />
              <button
                type="button"
                (click)="showConfirm.update((v) => !v)"
                aria-label="Afficher ou masquer la confirmation"
                class="absolute right-1.5 min-w-[44px] min-h-[44px] rounded-lg text-on-surface-variant hover:text-on-surface flex items-center justify-center cursor-pointer"
              >
                @if (showConfirm()) {
                  <svg class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.804 11.804 0 001 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z" />
                  </svg>
                } @else {
                  <svg class="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" />
                  </svg>
                }
              </button>
            </div>
          </div>

          <button
            type="submit"
            [disabled]="saving()"
            data-testid="btn-save-initial-password"
            class="mt-1 h-14 w-full rounded-xl bg-primary hover:bg-primary-container px-5 text-[20px] font-bold text-on-primary shadow-md disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary"
          >
            {{ saving() ? 'Enregistrement...' : 'Valider' }}
          </button>
        </form>
      </section>
    </app-auth-backdrop>
  `,
})
export class ChangerMotDePassePageComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);

  @ViewChild('backdrop') private backdropRef?: AuthBackdropComponent;

  readonly newPassword = signal<string>('');
  readonly confirmPassword = signal<string>('');
  readonly showNew = signal<boolean>(false);
  readonly showConfirm = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly publicIdentity = signal<PublicHotelIdentity | null>(null);
  readonly hotelName = computed(() => this.publicIdentity()?.hotelName ?? '');
  readonly hotelTagline = computed(() => this.publicIdentity()?.tagline ?? '');

  ngOnInit(): void {
    void fetchPublicHotelIdentity().then((identity) => {
      this.publicIdentity.set(identity);
    });
  }

  async handleSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.saving()) return;
    this.errorMessage.set(null);

    const pwd = this.newPassword();
    if (pwd.length < 10) {
      this.errorMessage.set('Le mot de passe doit contenir au moins 10 caractères.');
      return;
    }
    if (pwd !== this.confirmPassword()) {
      this.errorMessage.set('Les deux mots de passe ne sont pas identiques.');
      return;
    }

    this.saving.set(true);
    try {
      await this.authService.changeInitialPassword(pwd);
      this.backdropRef?.teardown();
      await this.router.navigate([this.authService.getFirstAuthorizedRoute()]);
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible d’enregistrer le mot de passe.',
      );
    } finally {
      this.saving.set(false);
    }
  }
}
