import {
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
import { PublicWeatherDto, resolveWeatherCodeInfo } from '@residence-blue/shared';
import { DakarDateTimeParts, formatDakarDateTime, msUntilNextMinute } from './dakar-clock.util';
import { WeatherIconComponent } from './weather-icon.component';

export interface PublicHotelIdentity {
  hotelName: string;
  tagline: string;
  fullAddress: string;
  supportPhone: string;
  secondaryPhones: string;
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

interface BatteryManagerLike {
  charging: boolean;
  level: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

const SESSION_PAUSED_KEY = 'rb_login_video_paused';

export const LOGIN_POSTER_BLUR_DATA_URI =
  'data:image/webp;base64,UklGRloAAABXRUJQVlA4IE4AAACQAwCdASoUAAsAPsFOoEqnpCMhsAgA8BgJQAAIdUy14O+P1d3gAP7QktBjLhPwVkD2J9OOpxdSfPUZfj/eJo6dwJhNQzShVKN1/fL/AAA=';

function readIdbCachedHotelSettings(): Promise<Partial<PublicHotelIdentity> | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('residence-blue-offline');
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains('hotelSettings')) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction('hotelSettings', 'readonly');
          const getReq = tx.objectStore('hotelSettings').get('default');
          getReq.onsuccess = () => {
            db.close();
            resolve((getReq.result as Partial<PublicHotelIdentity>) ?? null);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          resolve(null);
        }
      };
    } catch {
      resolve(null);
    }
  });
}

function normalizeIdentity(raw: Partial<PublicHotelIdentity> | null | undefined): PublicHotelIdentity | null {
  if (!raw || typeof raw !== 'object') return null;
  const hotelName = typeof raw.hotelName === 'string' ? raw.hotelName.trim() : '';
  const tagline = typeof raw.tagline === 'string' ? raw.tagline.trim() : '';
  const fullAddress = typeof raw.fullAddress === 'string' ? raw.fullAddress.trim() : '';
  const supportPhone = typeof raw.supportPhone === 'string' ? raw.supportPhone.trim() : '';
  const secondaryPhones = typeof raw.secondaryPhones === 'string' ? raw.secondaryPhones.trim() : '';
  if (!hotelName && !tagline && !fullAddress && !supportPhone && !secondaryPhones) {
    return null;
  }
  return { hotelName, tagline, fullAddress, supportPhone, secondaryPhones };
}

/**
 * Charge l'identité publique de l'hôtel depuis GET /api/hotel-settings
 * (avec repli sur le cache IndexedDB hors ligne), sans jamais inventer de valeurs.
 */
export async function fetchPublicHotelIdentity(): Promise<PublicHotelIdentity | null> {
  if (typeof fetch !== 'undefined' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    try {
      const res = await fetch('/api/hotel-settings', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as Partial<PublicHotelIdentity>;
        const normalized = normalizeIdentity(data);
        if (normalized) return normalized;
      }
    } catch {
      // Repli ci-dessous sur IndexedDB
    }
  }
  const cached = await readIdbCachedHotelSettings().catch(() => null);
  return normalizeIdentity(cached);
}

/**
 * Interroge uniquement l'API de l'application (GET /api/meteo/publique).
 * Retourne null silencieusement en cas de 204, d'erreur ou de réponse invalide.
 */
export async function fetchPublicWeather(): Promise<PublicWeatherDto | null> {
  if (typeof fetch === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return null;
  }
  try {
    const res = await fetch('/api/meteo/publique', { credentials: 'same-origin' });
    if (res.status !== 200) {
      return null;
    }
    const data = (await res.json()) as Partial<PublicWeatherDto>;
    if (
      !data ||
      typeof data.temperatureC !== 'number' ||
      typeof data.weatherCode !== 'number' ||
      typeof data.isDay !== 'boolean' ||
      typeof data.minTempC !== 'number' ||
      typeof data.maxTempC !== 'number' ||
      typeof data.label !== 'string' ||
      typeof data.updatedAt !== 'string'
    ) {
      return null;
    }
    return data as PublicWeatherDto;
  } catch {
    return null;
  }
}

/**
 * Extrait la liste unique des numéros de téléphone configurés pour l'hôtel.
 */
export function extractHotelPhones(identity: PublicHotelIdentity | null): string[] {
  if (!identity) return [];
  const rawParts: string[] = [];
  if (identity.supportPhone) rawParts.push(identity.supportPhone);
  if (identity.secondaryPhones) {
    for (const part of identity.secondaryPhones.split(/[\/,;|\n]+/)) {
      const clean = part.trim();
      if (clean) rawParts.push(clean);
    }
  }
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const phone of rawParts) {
    const key = phone.replace(/\s+/g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(phone);
  }
  return unique;
}

@Component({
  selector: 'app-auth-backdrop',
  standalone: true,
  imports: [CommonModule, WeatherIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block w-full' },
  template: `
    <div
      class="min-h-dvh w-full overflow-x-hidden bg-background text-on-background flex flex-col md:grid md:grid-cols-[40%_60%] lg:grid-cols-[60%_40%] md:h-dvh md:overflow-hidden"
      [attr.data-video-active]="shouldMountVideo() && !userPaused()"
    >
      <!-- Zone média : bandeau 200 px sous 768 px, colonne gauche 40 % (768-1023 px) et 60 % (>= 1024 px) -->
      <section
        #mediaLayer
        data-testid="auth-media-pane"
        aria-label="Ambiance et informations locales à Thiès"
        class="relative w-full h-[200px] shrink-0 md:h-full overflow-hidden select-none bg-[#0a2540] bg-cover bg-center flex flex-col justify-end"
        style="contain: layout paint;"
        [style.background-image]="'url(' + blurDataUri + ')'"
      >
        <picture aria-hidden="true">
          <source
            type="image/webp"
            srcset="/connexion/login-poster-640.webp 640w, /connexion/login-poster.webp 1280w"
            sizes="(max-width: 767px) 100vw, (max-width: 1023px) 40vw, 60vw"
          />
          <img
            src="/connexion/login-poster.jpg"
            srcset="/connexion/login-poster-640.jpg 640w, /connexion/login-poster.jpg 1280w"
            sizes="(max-width: 767px) 100vw, (max-width: 1023px) 40vw, 60vw"
            width="1280"
            height="720"
            alt=""
            fetchpriority="high"
            decoding="async"
            data-testid="connexion-poster-img"
            class="absolute inset-0 w-full h-full object-cover pointer-events-none"
          />
        </picture>

        @if (shouldMountVideo()) {
          <video
            #bgVideo
            muted
            playsinline
            loop
            autoplay
            preload="none"
            aria-hidden="true"
            disablepictureinpicture
            disableremoteplayback
            poster="/connexion/login-poster.webp"
            width="720"
            height="720"
            data-testid="connexion-bg-video"
            (canplay)="onVideoCanPlay()"
            (error)="onVideoError()"
            [class]="
              'absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-500 ' +
              (videoVisible() ? 'opacity-100' : 'opacity-0')
            "
          >
            <source src="/connexion/login-720.webm" type="video/webm" />
            <source src="/connexion/login-720.mp4" type="video/mp4" />
          </video>
        }

        <!-- Voile dégradé sombre (sans backdrop-filter) garantissant un contraste >= 4,5:1 -->
        <div
          class="absolute inset-0 pointer-events-none bg-gradient-to-t from-[#030d17]/95 via-[#071c2c]/80 via-55% to-[#0a2540]/20"
          aria-hidden="true"
        ></div>

        <!-- Date, heure (Africa/Dakar), météo (après chargement) et contrôle pause en bas à gauche -->
        <div class="relative z-10 w-full px-4 pb-3 pt-4 md:px-6 md:pb-6 lg:px-8 lg:pb-8 flex flex-col gap-3 md:gap-4">
          <div class="flex flex-wrap md:flex-col lg:flex-row lg:items-end justify-between gap-x-8 gap-y-2.5">
            <!-- Horloge & date Thiès : texte blanc non-intrusif pour lecteurs d'écran -->
            <div
              class="min-w-0 flex-1 text-white"
              aria-live="off"
              data-testid="connexion-clock-block"
            >
              <p
                class="text-[14px] md:text-[16px] lg:text-[18px] font-semibold tracking-wider text-white leading-tight"
                style="font-variant-caps: small-caps;"
                data-testid="connexion-clock-weekday"
              >
                {{ clockParts().weekday }}
              </p>
              <div class="mt-0.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <p
                  class="font-display-lg text-[28px] md:text-[32px] lg:text-[56px] leading-[1.08] font-medium text-white"
                  data-testid="connexion-clock-date"
                >
                  {{ clockParts().dateLabel }}
                </p>
                <time
                  [attr.datetime]="clockParts().isoDateKey + 'T' + clockParts().timeLabel"
                  class="text-[20px] md:text-[22px] lg:text-[28px] font-semibold text-white tabular-nums tracking-tight"
                  data-testid="connexion-clock-time"
                >
                  {{ clockParts().timeLabel }}
                </time>
              </div>
            </div>

            <!-- Météo à côté de la date (affichée uniquement si données valides disponibles) -->
            @if (visibleWeather(); as w) {
              <div
                class="shrink-0 flex items-center gap-2.5 lg:gap-3.5 text-white"
                aria-label="Météo à Thiès"
                aria-live="off"
                data-testid="connexion-weather"
              >
                <app-weather-icon
                  [kind]="weatherIconKind()"
                  [isDay]="w.isDay"
                  svgClass="w-10 h-10 md:w-11 md:h-11 lg:w-14 lg:h-14"
                />
                <div class="min-w-0">
                  <div class="flex items-baseline gap-2">
                    <span
                      class="text-[24px] md:text-[28px] lg:text-[38px] font-bold leading-none text-white tabular-nums"
                      data-testid="connexion-weather-temp"
                    >
                      {{ w.temperatureC }} °C
                    </span>
                    <span
                      class="text-xs md:text-sm font-semibold text-white"
                      data-testid="connexion-weather-city"
                    >
                      Thiès
                    </span>
                  </div>
                  <p
                    class="mt-0.5 text-xs md:text-sm font-medium text-white leading-tight"
                    data-testid="connexion-weather-label"
                  >
                    {{ w.label }}
                  </p>
                  <p
                    class="text-[11px] md:text-xs font-medium text-white/95 leading-tight tabular-nums"
                    data-testid="connexion-weather-minmax"
                  >
                    Min {{ w.minTempC }} °C · Max {{ w.maxTempC }} °C
                  </p>
                  <p
                    class="text-[10px] font-medium text-white/90 leading-tight"
                    data-testid="connexion-weather-attribution"
                  >
                    Données MET Norway
                  </p>
                </div>
              </div>
            }
          </div>

          <!-- Bouton accessible de mise en pause de l'animation en bas à gauche, sur le voile -->
          @if (environmentAllowsVideo() && !videoError() && !tornDown()) {
            <div class="hidden md:flex items-center">
              <button
                type="button"
                data-testid="toggle-video-pause-btn"
                (click)="toggleUserPause()"
                [attr.aria-pressed]="userPaused()"
                class="inline-flex min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-[#0a2540]/92 hover:bg-[#0a2540] text-white border border-white/25 shadow-lg items-center gap-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
              >
                @if (userPaused()) {
                  <svg class="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                } @else {
                  <svg class="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                  </svg>
                }
                <span>{{ userPaused() ? 'Reprendre l’animation' : 'Mettre l’animation en pause' }}</span>
              </button>
            </div>
          }
        </div>
      </section>

      <!-- Panneau formulaire opaque (fond de page du thème), centré en hauteur et largeur -->
      <main
        role="main"
        data-testid="auth-form-pane"
        class="w-full flex-1 min-h-0 overflow-y-auto bg-background text-on-background md:h-full"
      >
        <div class="w-full min-h-full px-4 py-6 md:px-6 md:py-8 flex items-center justify-center">
          <div class="w-full max-w-[420px]">
            <ng-content />
          </div>
        </div>
      </main>
    </div>
  `,
})
export class AuthBackdropComponent implements OnInit, OnDestroy {
  private readonly ngZone = inject(NgZone);
  readonly blurDataUri = LOGIN_POSTER_BLUR_DATA_URI;

  @ViewChild('bgVideo') private bgVideoRef?: ElementRef<HTMLVideoElement>;
  @ViewChild('mediaLayer') private mediaLayerRef?: ElementRef<HTMLElement>;

  readonly environmentAllowsVideo = signal<boolean>(false);
  readonly loadGateOpen = signal<boolean>(false);
  readonly userPaused = signal<boolean>(false);
  readonly videoError = signal<boolean>(false);
  readonly videoVisible = signal<boolean>(false);
  readonly tornDown = signal<boolean>(false);

  readonly isOnline = signal<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  readonly clockNow = signal<Date>(new Date());
  readonly clockParts = computed<DakarDateTimeParts>(() => formatDakarDateTime(this.clockNow()));

  readonly weather = signal<PublicWeatherDto | null>(null);
  readonly visibleWeather = computed(() => (this.isOnline() ? this.weather() : null));
  readonly weatherIconKind = computed(() => {
    const w = this.visibleWeather();
    return w ? resolveWeatherCodeInfo(w.weatherCode).icon : 'sun';
  });

  readonly shouldMountVideo = computed(
    () =>
      !this.tornDown() &&
      this.environmentAllowsVideo() &&
      this.loadGateOpen() &&
      !this.userPaused() &&
      !this.videoError(),
  );

  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private weatherTimer: ReturnType<typeof setTimeout> | null = null;
  private idleCallbackId: number | null = null;
  private clockTimer: ReturnType<typeof setTimeout> | null = null;
  private weatherStarted = false;
  private motionQuery: MediaQueryList | null = null;
  private networkInfo: NetworkInformationLike | null = null;
  private batteryManager: BatteryManagerLike | null = null;
  private lowBattery = false;
  private inViewport = true;
  private intersectionObserver: IntersectionObserver | null = null;

  private readonly onConstraintChange = () => {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    this.isOnline.set(online);
    this.evaluateEnvironment();
    if (online && this.loadGateOpen() && !this.weather() && !this.tornDown()) {
      this.triggerWeatherFetch();
    }
  };
  private readonly onLoad = () => this.schedulePostLoadTasks();
  private readonly onVisibilityChange = () => {
    this.syncPlaybackState();
    if (typeof document !== 'undefined' && !document.hidden) {
      this.clockNow.set(new Date());
      this.scheduleNextClockTick();
    }
  };

  ngOnInit(): void {
    this.userPaused.set(this.readSessionPaused());
    this.clockNow.set(new Date());
    this.bindLoadTrigger();
  }

  ngOnDestroy(): void {
    this.teardown();
  }

  toggleUserPause(): void {
    const next = !this.userPaused();
    this.userPaused.set(next);
    this.persistSessionPaused(next);
    if (next) {
      this.unloadVideoElement();
    } else {
      this.evaluateEnvironment();
      if (this.environmentAllowsVideo() && this.loadGateOpen()) {
        setTimeout(() => this.syncPlaybackState(), 0);
      }
    }
  }

  onVideoCanPlay(): void {
    this.videoVisible.set(true);
    this.syncPlaybackState();
  }

  onVideoError(): void {
    this.videoError.set(true);
    this.videoVisible.set(false);
    this.unloadVideoElement();
  }

  /**
   * Libère immédiatement la vidéo (pause, retrait des sources, load()) et le minuteur d'horloge.
   */
  teardown(): void {
    this.tornDown.set(true);
    this.clearWeatherTimer();
    this.clearScheduledMount();
    this.clearClockTimer();
    this.unloadVideoElement();
    this.unbindEnvironmentWatchers();
  }

  private clearWeatherTimer(): void {
    if (this.weatherTimer !== null) {
      clearTimeout(this.weatherTimer);
      this.weatherTimer = null;
    }
  }

  private scheduleNextClockTick(): void {
    this.clearClockTimer();
    if (this.tornDown()) return;
    const delay = msUntilNextMinute(Date.now());
    this.ngZone.runOutsideAngular(() => {
      this.clockTimer = setTimeout(() => {
        if (this.tornDown()) return;
        this.ngZone.run(() => {
          this.clockNow.set(new Date());
        });
        this.scheduleNextClockTick();
      }, delay);
    });
  }

  private clearClockTimer(): void {
    if (this.clockTimer !== null) {
      clearTimeout(this.clockTimer);
      this.clockTimer = null;
    }
  }

  private readSessionPaused(): boolean {
    try {
      return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SESSION_PAUSED_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private persistSessionPaused(paused: boolean): void {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(SESSION_PAUSED_KEY, paused ? 'true' : 'false');
      }
    } catch {
      // sessionStorage indisponible
    }
  }

  private bindLoadTrigger(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    this.ngZone.runOutsideAngular(() => {
      document.addEventListener('visibilitychange', this.onVisibilityChange);

      if (document.readyState === 'complete') {
        this.schedulePostLoadTasks(550);
      } else {
        window.addEventListener('load', this.onLoad, { once: true });
      }
    });
  }

  private ensureViewportObserver(): void {
    if (this.intersectionObserver || typeof IntersectionObserver === 'undefined' || this.tornDown()) {
      return;
    }
    const el = this.mediaLayerRef?.nativeElement;
    if (!el) return;
    this.intersectionObserver = new IntersectionObserver((entries) => {
      this.inViewport = entries.some((e) => e.isIntersecting);
      this.syncPlaybackState();
    });
    this.intersectionObserver.observe(el);
  }

  private schedulePostLoadTasks(initialDelayMs = 0): void {
    if (this.tornDown()) return;
    if (!this.weatherStarted && this.weatherTimer === null) {
      this.weatherTimer = setTimeout(() => {
        this.weatherTimer = null;
        this.triggerWeatherFetch();
      }, initialDelayMs + 600);
    }
    if (this.loadGateOpen()) return;

    const openGate = () => {
      if (this.tornDown()) return;
      this.clearScheduledMount();
      this.bindEnvironmentWatchers();
      this.ngZone.run(() => {
        this.evaluateEnvironment();
      });
      setTimeout(() => {
        if (this.tornDown()) return;
        this.scheduleNextClockTick();
        this.ngZone.run(() => {
          this.loadGateOpen.set(true);
        });
        setTimeout(() => this.ensureViewportObserver(), 50);
      }, 150);
    };

    const scheduleIdleGate = () => {
      if (this.tornDown() || this.loadGateOpen()) return;
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        const ric = (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number })
          .requestIdleCallback;
        this.idleCallbackId = ric(openGate, { timeout: 250 });
      }
      this.idleTimer = setTimeout(openGate, 250);
    };

    if (initialDelayMs > 0) {
      this.idleTimer = setTimeout(() => {
        this.idleTimer = null;
        scheduleIdleGate();
      }, initialDelayMs);
    } else {
      scheduleIdleGate();
    }
  }

  private triggerWeatherFetch(): void {
    if (this.weatherStarted || this.tornDown()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    this.weatherStarted = true;
    void fetchPublicWeather().then((data) => {
      if (!this.tornDown() && data) {
        this.ngZone.run(() => {
          this.weather.set(data);
        });
      }
    });
  }

  private clearScheduledMount(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.idleCallbackId !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
      const cancelRic = (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback;
      cancelRic(this.idleCallbackId);
      this.idleCallbackId = null;
    }
  }

  private bindEnvironmentWatchers(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('resize', this.onConstraintChange, { passive: true });
    window.addEventListener('online', this.onConstraintChange);
    window.addEventListener('offline', this.onConstraintChange);

    if (typeof window.matchMedia === 'function') {
      this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.motionQuery.addEventListener?.('change', this.onConstraintChange);
    }

    const nav = navigator as unknown as {
      connection?: NetworkInformationLike;
      getBattery?: () => Promise<BatteryManagerLike>;
    };
    if (nav.connection) {
      this.networkInfo = nav.connection;
      this.networkInfo.addEventListener?.('change', this.onConstraintChange);
    }
    if (typeof nav.getBattery === 'function') {
      this.ngZone.runOutsideAngular(() => {
        setTimeout(() => {
          if (this.tornDown() || typeof nav.getBattery !== 'function') return;
          void nav
            .getBattery()
            .then((battery) => {
              if (this.tornDown()) return;
              this.batteryManager = battery;
              this.lowBattery = !battery.charging && battery.level <= 0.2;
              battery.addEventListener?.('levelchange', this.onBatteryUpdate);
              battery.addEventListener?.('chargingchange', this.onBatteryUpdate);
              this.ngZone.run(() => {
                this.evaluateEnvironment();
              });
            })
            .catch(() => {
              // API batterie non disponible
            });
        }, 900);
      });
    }
  }

  private readonly onBatteryUpdate = () => {
    if (!this.batteryManager) return;
    this.lowBattery = !this.batteryManager.charging && this.batteryManager.level <= 0.2;
    this.evaluateEnvironment();
  };

  private unbindEnvironmentWatchers(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onConstraintChange);
      window.removeEventListener('online', this.onConstraintChange);
      window.removeEventListener('offline', this.onConstraintChange);
      window.removeEventListener('load', this.onLoad);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.motionQuery?.removeEventListener?.('change', this.onConstraintChange);
    this.networkInfo?.removeEventListener?.('change', this.onConstraintChange);
    this.batteryManager?.removeEventListener?.('levelchange', this.onBatteryUpdate);
    this.batteryManager?.removeEventListener?.('chargingchange', this.onBatteryUpdate);
    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;
  }

  private evaluateEnvironment(): void {
    if (typeof window === 'undefined') {
      this.environmentAllowsVideo.set(false);
      return;
    }

    const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    const wideEnough = window.innerWidth >= 768;
    const reducedMotion = Boolean(this.motionQuery?.matches);
    const saveData = Boolean(this.networkInfo?.saveData);
    const effType = String(this.networkInfo?.effectiveType ?? '').toLowerCase();
    const slowConnection = effType === 'slow-2g' || effType === '2g' || effType === '3g';

    const allowed = isOnline && wideEnough && !reducedMotion && !saveData && !slowConnection && !this.lowBattery;
    this.environmentAllowsVideo.set(allowed);
    if (!allowed) {
      this.unloadVideoElement();
    }
  }

  private syncPlaybackState(): void {
    const video = this.bgVideoRef?.nativeElement;
    if (!video) return;
    const shouldPlay =
      !this.tornDown() &&
      this.environmentAllowsVideo() &&
      !this.userPaused() &&
      !this.videoError() &&
      (typeof document === 'undefined' || !document.hidden) &&
      this.inViewport;

    if (shouldPlay) {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Lecture différée bloquée par le navigateur
        });
      }
    } else if (!video.paused) {
      video.pause();
    }
  }

  private unloadVideoElement(): void {
    this.videoVisible.set(false);
    const video = this.bgVideoRef?.nativeElement;
    if (!video) return;
    try {
      video.pause();
      const sources = video.querySelectorAll('source');
      sources.forEach((s) => s.remove());
      video.removeAttribute('src');
      video.load();
    } catch {
      // Ignorer
    }
  }
}
