import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import {
  AuthBackdropComponent,
  PublicHotelIdentity,
  extractHotelPhones,
  fetchPublicHotelIdentity,
} from './auth-backdrop.component';

@Component({
  selector: 'app-connexion-page',
  standalone: true,
  imports: [CommonModule, AuthBackdropComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-auth-backdrop #backdrop>
      <section
        aria-labelledby="connexion-heading"
        class="w-full max-w-[420px] rounded-2xl bg-surface-container-lowest border border-outline-variant/60 shadow-xl p-6 sm:p-8 flex flex-col gap-5 text-on-surface"
        data-testid="connexion-card"
      >
        <!-- En-tête identité hôtel (issu de la route publique) -->
        <header class="flex items-center gap-3.5">
          <div
            class="w-12 h-12 rounded-full bg-[#e6f3f4] p-0.5 ring-1 ring-primary/25 flex items-center justify-center shadow-sm shrink-0 overflow-hidden"
          >
            <img
              src="/assets/images/logo-residence-blue.webp"
              alt="Logo de l’établissement"
              width="48"
              height="48"
              data-testid="connexion-brand-logo"
              class="w-full h-full rounded-full object-cover block"
            />
          </div>
          <div class="min-w-0 flex-1">
            @if (hotelName()) {
              <p
                class="font-headline-sm text-lg font-bold text-primary tracking-tight leading-snug truncate"
                data-testid="connexion-hotel-name"
              >
                {{ hotelName() }}
              </p>
            }
            @if (hotelTagline()) {
              <p
                class="font-body-sm text-xs text-on-surface-variant leading-snug truncate"
                data-testid="connexion-hotel-tagline"
              >
                {{ hotelTagline() }}
              </p>
            }
          </div>
        </header>

        <div>
          <h1
            id="connexion-heading"
            class="font-serif text-[28px] leading-tight font-bold text-on-surface"
          >
            Connexion
          </h1>
        </div>

        @if (!isOnline()) {
          <div
            class="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5"
            role="status"
            data-testid="offline-notice"
          >
            <svg class="w-5 h-5 shrink-0 text-amber-800 mt-0.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M22.99 9C19.15 5.16 13.8 3.76 8.84 4.78l2.52 2.52c3.47-.17 6.99 1.05 9.63 3.7l2-2zm-4 4c-1.29-1.29-2.84-2.13-4.49-2.56l3.53 3.53.96-.97zM2 3.05L5.07 6.1C3.6 6.82 2.22 7.78 1 9l2 2c1.23-1.23 2.65-2.16 4.17-2.78l2.24 2.24C7.79 10.89 6.27 11.74 5 13l2 2c1.35-1.35 3.11-2.04 4.89-2.06l2.55 2.55C12.71 15.72 11.09 16.43 9.7 17.7L12 20l3.7-3.7 3.25 3.25L20.22 18.3 3.27 1.35 2 3.05z" />
            </svg>
            <span class="text-sm font-medium leading-snug">
              Pas de connexion internet. Vérifiez le Wi-Fi.
            </span>
          </div>
        }

        @if (inactivityNotice()) {
          <div
            class="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-start gap-2.5"
            role="status"
            data-testid="inactivity-notice"
          >
            <svg class="w-5 h-5 shrink-0 text-amber-800 mt-0.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z" />
            </svg>
            <span class="text-sm font-medium leading-snug">
              Votre session a été fermée automatiquement après 30 minutes d’inactivité.
            </span>
          </div>
        }

        <form
          id="pms-login-form"
          class="flex flex-col gap-4"
          novalidate
          (submit)="handleLogin($event)"
        >
          <!-- Adresse e-mail -->
          <div class="flex flex-col gap-1.5">
            <label
              for="user-login"
              class="text-sm font-semibold text-on-surface"
            >
              Adresse e-mail
            </label>
            <input
              #loginInput
              id="user-login"
              type="email"
              inputmode="email"
              autocomplete="username"
              [value]="login()"
              (input)="onLoginChange($event)"
              (focus)="ensureSubmitVisible()"
              [disabled]="isSubmitting()"
              [attr.aria-invalid]="loginInvalid()"
              [attr.aria-describedby]="loginInvalid() ? 'user-login-error' : null"
              [class]="
                loginInvalid()
                  ? 'w-full h-14 px-4 rounded-xl bg-surface-container-lowest text-on-surface text-[18px] leading-normal border-2 border-error outline-none focus:ring-2 focus:ring-error/25 transition-colors'
                  : 'w-full h-14 px-4 rounded-xl bg-surface-container-low text-on-surface text-[18px] leading-normal border border-outline-variant outline-none focus:bg-surface-container-lowest focus:border-primary focus:ring-2 focus:ring-primary/25 transition-colors'
              "
            />
            @if (loginInvalid()) {
              <p
                id="user-login-error"
                class="text-sm font-medium text-error flex items-center gap-1.5"
                role="alert"
              >
                <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
                </svg>
                <span>Veuillez saisir votre adresse e-mail.</span>
              </p>
            }
          </div>

          <!-- Mot de passe -->
          <div class="flex flex-col gap-1.5">
            <label
              for="user-password"
              class="text-sm font-semibold text-on-surface"
            >
              Mot de passe
            </label>
            <div class="relative flex items-center">
              <input
                id="user-password"
                [type]="showPassword() ? 'text' : 'password'"
                autocomplete="current-password"
                [value]="password()"
                (input)="onPasswordChange($event)"
                (focus)="ensureSubmitVisible()"
                [disabled]="isSubmitting()"
                [attr.aria-invalid]="passwordInvalid()"
                [attr.aria-describedby]="passwordInvalid() ? 'user-password-error' : null"
                [class]="
                  passwordInvalid()
                    ? 'w-full h-14 pl-4 pr-14 rounded-xl bg-surface-container-lowest text-on-surface text-[18px] leading-normal border-2 border-error outline-none focus:ring-2 focus:ring-error/25 transition-colors'
                    : 'w-full h-14 pl-4 pr-14 rounded-xl bg-surface-container-low text-on-surface text-[18px] leading-normal border border-outline-variant outline-none focus:bg-surface-container-lowest focus:border-primary focus:ring-2 focus:ring-primary/25 transition-colors'
                "
              />
              <button
                type="button"
                id="toggle-pwd-btn"
                (click)="togglePasswordVisibility()"
                [attr.aria-pressed]="showPassword()"
                aria-label="Afficher ou masquer le mot de passe"
                class="absolute right-1.5 min-w-[44px] min-h-[44px] rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
              >
                @if (showPassword()) {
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
            @if (passwordInvalid()) {
              <p
                id="user-password-error"
                class="text-sm font-medium text-error flex items-center gap-1.5"
                role="alert"
              >
                <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
                </svg>
                <span>Veuillez saisir votre mot de passe.</span>
              </p>
            }
          </div>

          <!-- Bannière d'erreur d'authentification juste sous les champs -->
          @if (errorMessage()) {
            <div
              class="p-3.5 rounded-xl bg-error-container/70 border border-error/40 text-on-error-container flex items-start gap-2.5"
              role="alert"
              aria-live="assertive"
              data-test="error-banner"
            >
              <svg class="w-5 h-5 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
              </svg>
              <span class="text-sm font-semibold leading-snug">{{ errorMessage() }}</span>
            </div>
          }

          <!-- Bouton principal + case Rester connecté à côté -->
          <div class="pt-1 flex flex-col sm:flex-row sm:items-center gap-3">
            <button
              id="login-btn"
              type="submit"
              [disabled]="isSubmitting()"
              [class]="
                isSubmitting()
                  ? 'w-full sm:flex-1 h-14 px-5 rounded-xl bg-primary opacity-80 cursor-wait text-on-primary text-[20px] font-bold flex items-center justify-center gap-2 shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary'
                  : 'w-full sm:flex-1 h-14 px-5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-[20px] font-bold flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary cursor-pointer'
              "
            >
              @if (isSubmitting()) {
                <svg class="w-5 h-5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" />
                  <path class="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z" />
                </svg>
                <span id="btn-text">Connexion...</span>
              } @else {
                <span id="btn-text">Se connecter</span>
              }
            </button>

            <label
              for="remember-me"
              class="min-h-[44px] flex items-center gap-2.5 cursor-pointer select-none sm:max-w-[170px]"
            >
              <input
                type="checkbox"
                id="remember-me"
                [checked]="stayConnected8h()"
                (change)="onStayConnectedChange($event)"
                class="w-5 h-5 rounded border-outline-variant text-primary accent-primary shrink-0 cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
              />
              <span class="text-xs font-medium text-on-surface-variant leading-tight">
                Rester connecté sur cet appareil (8 h)
              </span>
            </label>
          </div>

          <div class="flex items-center justify-between pt-1">
            <button
              type="button"
              (click)="onForgotPassword()"
              class="min-h-[44px] px-1 text-sm font-semibold text-primary hover:underline bg-transparent border-0 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
            >
              Mot de passe oublié ?
            </button>

            @if (isHttps()) {
              <div
                class="inline-flex items-center gap-1.5 text-xs font-medium text-tertiary"
                data-testid="https-security-badge"
              >
                <svg class="w-4 h-4 text-primary" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z" />
                </svg>
                <span>Connexion sécurisée</span>
              </div>
            }
          </div>

          @if (forgotPasswordOpen()) {
            <div
              class="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm text-on-surface space-y-1.5"
              role="status"
              data-testid="forgot-password-message"
            >
              <p class="font-medium leading-snug">
                Demandez à la direction de l’hôtel de réinitialiser votre mot de passe.
              </p>
              @if (hotelPhones().length > 0) {
                <div class="flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                  @for (phone of hotelPhones(); track phone) {
                    <a
                      [href]="'tel:' + phone.replace(/\s+/g, '')"
                      class="inline-flex items-center gap-1 font-semibold text-primary hover:underline min-h-[36px]"
                    >
                      <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M6.62 10.79a15.053 15.053 0 006.59 6.59l2.2-2.2a1 1 0 011.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 011 1V20a1 1 0 01-1 1C10.61 21 3 13.39 3 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.25.2 2.46.57 3.58a1 1 0 01-.24 1.01l-2.21 2.2z" />
                      </svg>
                      <span>{{ phone }}</span>
                    </a>
                  }
                </div>
              }
            </div>
          }
        </form>

        @if (hotelAddress()) {
          <footer
            class="pt-3 border-t border-outline-variant/40 text-center text-xs text-on-surface-variant"
            data-testid="connexion-hotel-address"
          >
            {{ hotelAddress() }}
          </footer>
        }
      </section>
    </app-auth-backdrop>
  `,
})
export class ConnexionPageComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly authService = inject(AuthService);
  private readonly ngZone = inject(NgZone, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly route = inject(ActivatedRoute, { optional: true });

  @ViewChild('loginInput') private loginInputRef?: ElementRef<HTMLInputElement>;
  @ViewChild('backdrop') private backdropRef?: AuthBackdropComponent;

  readonly login = signal<string>('');
  readonly password = signal<string>('');
  readonly stayConnected8h = signal<boolean>(false);
  readonly showPassword = signal<boolean>(false);
  readonly inactivityNotice = signal<boolean>(false);
  readonly submitting = signal<boolean>(false);

  readonly loginInvalid = signal<boolean>(false);
  readonly passwordInvalid = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly forgotPasswordOpen = signal<boolean>(false);

  readonly publicIdentity = signal<PublicHotelIdentity | null>(null);
  readonly hotelName = computed(() => this.publicIdentity()?.hotelName ?? '');
  readonly hotelTagline = computed(() => this.publicIdentity()?.tagline ?? '');
  readonly hotelAddress = computed(() => this.publicIdentity()?.fullAddress ?? '');
  readonly hotelPhones = computed(() => extractHotelPhones(this.publicIdentity()));

  readonly isOnline = signal<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  readonly isHttps = signal<boolean>(
    typeof window !== 'undefined' && window.location?.protocol === 'https:',
  );
  readonly isSubmitting = computed(() => this.submitting() || this.authService.isLoading());

  private readonly onOnlineChange = () => {
    this.isOnline.set(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  };

  ngOnInit(): void {
    const reason = this.route?.snapshot?.queryParamMap?.get('reason');
    if (reason === 'inactivity' || this.authService.inactivityExpired()) {
      this.inactivityNotice.set(true);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnlineChange);
      window.addEventListener('offline', this.onOnlineChange);
    }
    void fetchPublicHotelIdentity().then((identity) => {
      if (typeof this.ngZone?.run === 'function') {
        this.ngZone.run(() => this.publicIdentity.set(identity));
      } else {
        this.publicIdentity.set(identity);
      }
    });
  }

  ngAfterViewInit(): void {
    const focusFn = () => {
      const el = this.loginInputRef?.nativeElement;
      if (el && typeof document !== 'undefined' && document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
    };
    if (typeof this.ngZone?.runOutsideAngular === 'function') {
      this.ngZone.runOutsideAngular(() => setTimeout(focusFn, 0));
    } else {
      setTimeout(focusFn, 0);
    }
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnlineChange);
      window.removeEventListener('offline', this.onOnlineChange);
    }
    this.backdropRef?.teardown();
  }

  togglePasswordVisibility(): void {
    this.showPassword.update((v) => !v);
  }

  onLoginChange(event: Event): void {
    this.login.set((event.target as HTMLInputElement).value);
    this.loginInvalid.set(false);
    this.errorMessage.set(null);
  }

  onPasswordChange(event: Event): void {
    this.password.set((event.target as HTMLInputElement).value);
    this.passwordInvalid.set(false);
    this.errorMessage.set(null);
  }

  onStayConnectedChange(event: Event): void {
    this.stayConnected8h.set((event.target as HTMLInputElement).checked);
  }

  onForgotPassword(): void {
    this.forgotPasswordOpen.update((open) => !open);
  }

  ensureSubmitVisible(): void {
    if (typeof window === 'undefined' || window.innerWidth >= 768) return;
    setTimeout(() => {
      document.getElementById('login-btn')?.scrollIntoView?.({
        block: 'nearest',
        behavior: 'smooth',
      });
    }, 150);
  }

  async handleLogin(event?: Event): Promise<void> {
    if (event) event.preventDefault();
    if (this.isSubmitting()) return;

    const currentLogin = this.login().trim();
    const currentPassword = this.password();

    let hasError = false;
    if (!currentLogin) {
      this.loginInvalid.set(true);
      hasError = true;
    }
    if (!currentPassword) {
      this.passwordInvalid.set(true);
      hasError = true;
    }
    if (hasError) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.isOnline.set(false);
      this.errorMessage.set('Pas de connexion internet. Vérifiez le Wi-Fi.');
      return;
    }

    this.submitting.set(true);
    try {
      this.errorMessage.set(null);
      await this.authService.login({
        login: currentLogin,
        password: currentPassword,
        stayConnected8h: this.stayConnected8h(),
      });
      this.backdropRef?.teardown();
      const targetRoute = this.authService.getFirstAuthorizedRoute();
      await this.router?.navigate([targetRoute]);
    } catch (err) {
      this.errorMessage.set(this.formatLoginError(err));
    } finally {
      this.submitting.set(false);
    }
  }

  private formatLoginError(err: unknown): string {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'Pas de connexion internet. Vérifiez le Wi-Fi.';
    }
    if (err instanceof TypeError) {
      return 'Serveur indisponible. Vérifiez la connexion ou réessayez.';
    }
    if (err instanceof Error) {
      if (/HTTP\s*(500|502|503|504)|Failed to fetch|NetworkError/i.test(err.message)) {
        return 'Serveur indisponible. Réessayez dans un instant.';
      }
      return err.message;
    }
    return 'Identifiants incorrects. Veuillez vérifier votre adresse e-mail ou votre mot de passe.';
  }
}
