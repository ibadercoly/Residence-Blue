import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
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
        class="w-full max-w-[440px] rounded-2xl bg-[#ffffff] border border-outline-variant/50 shadow-2xl p-6 sm:p-8 flex flex-col gap-5 text-[#161d20]"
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
            class="font-serif text-[28px] leading-tight font-bold text-[#161d20]"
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
            <span class="material-symbols-outlined text-[20px] shrink-0 text-amber-800 mt-0.5" aria-hidden="true">
              wifi_off
            </span>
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
            <span class="material-symbols-outlined text-[20px] shrink-0 text-amber-800 mt-0.5" aria-hidden="true">
              schedule
            </span>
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
              class="text-sm font-semibold text-[#161d20]"
            >
              Adresse e-mail
            </label>
            <input
              #loginInput
              id="user-login"
              type="email"
              inputmode="email"
              autocomplete="username"
              autofocus
              [value]="login()"
              (input)="onLoginChange($event)"
              [disabled]="isSubmitting()"
              [attr.aria-invalid]="loginInvalid()"
              [attr.aria-describedby]="loginInvalid() ? 'user-login-error' : null"
              [class]="
                loginInvalid()
                  ? 'w-full h-14 px-4 rounded-xl bg-[#ffffff] text-[#161d20] text-[18px] leading-normal border-2 border-[#ba1a1a] outline-none focus:ring-2 focus:ring-[#ba1a1a]/25 transition-colors'
                  : 'w-full h-14 px-4 rounded-xl bg-[#f8fbfd] text-[#161d20] text-[18px] leading-normal border border-outline-variant outline-none focus:bg-[#ffffff] focus:border-primary focus:ring-2 focus:ring-primary/25 transition-colors'
              "
            />
            @if (loginInvalid()) {
              <p
                id="user-login-error"
                class="text-sm font-medium text-[#ba1a1a] flex items-center gap-1.5"
                role="alert"
              >
                <span class="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">error</span>
                <span>Veuillez saisir votre adresse e-mail.</span>
              </p>
            }
          </div>

          <!-- Mot de passe -->
          <div class="flex flex-col gap-1.5">
            <label
              for="user-password"
              class="text-sm font-semibold text-[#161d20]"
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
                [disabled]="isSubmitting()"
                [attr.aria-invalid]="passwordInvalid()"
                [attr.aria-describedby]="passwordInvalid() ? 'user-password-error' : null"
                [class]="
                  passwordInvalid()
                    ? 'w-full h-14 pl-4 pr-14 rounded-xl bg-[#ffffff] text-[#161d20] text-[18px] leading-normal border-2 border-[#ba1a1a] outline-none focus:ring-2 focus:ring-[#ba1a1a]/25 transition-colors'
                    : 'w-full h-14 pl-4 pr-14 rounded-xl bg-[#f8fbfd] text-[#161d20] text-[18px] leading-normal border border-outline-variant outline-none focus:bg-[#ffffff] focus:border-primary focus:ring-2 focus:ring-primary/25 transition-colors'
                "
              />
              <button
                type="button"
                id="toggle-pwd-btn"
                (click)="togglePasswordVisibility()"
                [attr.aria-pressed]="showPassword()"
                aria-label="Afficher ou masquer le mot de passe"
                class="absolute right-1.5 min-w-[44px] min-h-[44px] rounded-lg text-on-surface-variant hover:text-[#161d20] hover:bg-surface-container-low flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
              >
                <span class="material-symbols-outlined text-[22px]" aria-hidden="true">
                  {{ showPassword() ? 'visibility_off' : 'visibility' }}
                </span>
              </button>
            </div>
            @if (passwordInvalid()) {
              <p
                id="user-password-error"
                class="text-sm font-medium text-[#ba1a1a] flex items-center gap-1.5"
                role="alert"
              >
                <span class="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">error</span>
                <span>Veuillez saisir votre mot de passe.</span>
              </p>
            }
          </div>

          <!-- Bannière d'erreur d'authentification juste sous les champs -->
          @if (errorMessage()) {
            <div
              class="p-3.5 rounded-xl bg-[#ffdad6]/70 border border-[#ba1a1a]/40 text-[#93000a] flex items-start gap-2.5"
              role="alert"
              aria-live="assertive"
              data-test="error-banner"
            >
              <span class="material-symbols-outlined text-[20px] shrink-0 mt-0.5" aria-hidden="true">error</span>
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
                <span class="material-symbols-outlined text-[22px] animate-spin" aria-hidden="true">
                  progress_activity
                </span>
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
                <span class="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">
                  verified_user
                </span>
                <span>Connexion sécurisée</span>
              </div>
            }
          </div>

          @if (forgotPasswordOpen()) {
            <div
              class="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm text-[#161d20] space-y-1.5"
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
                      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">call</span>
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
      this.publicIdentity.set(identity);
    });
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      const el = this.loginInputRef?.nativeElement;
      if (el && typeof document !== 'undefined' && document.activeElement !== el) {
        el.focus();
      }
    }, 0);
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
