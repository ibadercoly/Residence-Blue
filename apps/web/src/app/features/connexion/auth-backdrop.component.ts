import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';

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
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-h-dvh w-full' },
  template: `
    <div
      class="relative min-h-dvh w-full overflow-x-hidden bg-[#0a2540] flex flex-col justify-center"
      [attr.data-video-active]="shouldMountVideo() && !userPaused()"
    >
      <!-- Arrière-plan média fixe (aucun décalage de mise en page, zéro flash blanc) -->
      <div
        #mediaLayer
        class="fixed inset-0 z-0 w-full h-full overflow-hidden pointer-events-none select-none bg-[#0a2540] bg-cover bg-center"
        [style.background-image]="'url(' + blurDataUri + ')'"
        aria-hidden="true"
      >
        <picture>
          <source
            type="image/webp"
            srcset="/connexion/login-poster-640.webp 640w, /connexion/login-poster.webp 1280w"
            sizes="100vw"
          />
          <img
            src="/connexion/login-poster.jpg"
            srcset="/connexion/login-poster-640.jpg 640w, /connexion/login-poster.jpg 1280w"
            sizes="100vw"
            width="1280"
            height="720"
            alt=""
            fetchpriority="high"
            decoding="async"
            data-testid="connexion-poster-img"
            class="absolute inset-0 w-full h-full object-cover"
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
              'absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ' +
              (videoVisible() ? 'opacity-100' : 'opacity-0')
            "
          >
            <source src="/connexion/login-720.webm" type="video/webm" />
            <source src="/connexion/login-720.mp4" type="video/mp4" />
          </video>
        }

        <!-- Voile dégradé sombre sans flou CSS coûteux pour garantir un contraste >= 4,5:1 -->
        <div
          class="absolute inset-0 bg-gradient-to-br from-[#071c22]/80 via-[#0a2540]/72 to-[#003b42]/82"
          aria-hidden="true"
        ></div>
      </div>

      <!-- Contenu principal centré -->
      <main
        role="main"
        class="relative z-10 w-full min-h-dvh flex flex-col items-center justify-center px-4 py-6 sm:py-10"
      >
        <ng-content />
      </main>

      <!-- Bouton accessible de mise en pause de l'animation (grand écran uniquement) -->
      @if (environmentAllowsVideo() && !videoError() && !tornDown()) {
        <button
          type="button"
          data-testid="toggle-video-pause-btn"
          (click)="toggleUserPause()"
          [attr.aria-pressed]="userPaused()"
          class="hidden md:inline-flex fixed bottom-4 left-4 z-20 min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-[#0a2540]/92 hover:bg-[#0a2540] text-white border border-white/25 shadow-lg items-center gap-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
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
      }
    </div>
  `,
})
export class AuthBackdropComponent implements OnInit, OnDestroy {
  readonly blurDataUri = LOGIN_POSTER_BLUR_DATA_URI;

  @ViewChild('bgVideo') private bgVideoRef?: ElementRef<HTMLVideoElement>;
  @ViewChild('mediaLayer') private mediaLayerRef?: ElementRef<HTMLElement>;

  readonly environmentAllowsVideo = signal<boolean>(false);
  readonly loadGateOpen = signal<boolean>(false);
  readonly userPaused = signal<boolean>(false);
  readonly videoError = signal<boolean>(false);
  readonly videoVisible = signal<boolean>(false);
  readonly tornDown = signal<boolean>(false);

  readonly shouldMountVideo = computed(
    () =>
      !this.tornDown() &&
      this.environmentAllowsVideo() &&
      this.loadGateOpen() &&
      !this.userPaused() &&
      !this.videoError(),
  );

  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private idleCallbackId: number | null = null;
  private motionQuery: MediaQueryList | null = null;
  private networkInfo: NetworkInformationLike | null = null;
  private batteryManager: BatteryManagerLike | null = null;
  private lowBattery = false;
  private inViewport = true;
  private intersectionObserver: IntersectionObserver | null = null;

  private readonly onConstraintChange = () => this.evaluateEnvironment();
  private readonly onLoad = () => this.scheduleIdleVideoMount();
  private readonly onVisibilityChange = () => this.syncPlaybackState();

  ngOnInit(): void {
    this.userPaused.set(this.readSessionPaused());
    this.bindEnvironmentWatchers();
    this.evaluateEnvironment();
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
   * Libère immédiatement la vidéo (pause, retrait des sources, load()) lors de la connexion ou sortie.
   */
  teardown(): void {
    this.tornDown.set(true);
    this.clearScheduledMount();
    this.unloadVideoElement();
    this.unbindEnvironmentWatchers();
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
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    if (document.readyState === 'complete') {
      this.scheduleIdleVideoMount();
    } else {
      window.addEventListener('load', this.onLoad, { once: true });
    }

    if (typeof IntersectionObserver !== 'undefined') {
      setTimeout(() => {
        const el = this.mediaLayerRef?.nativeElement;
        if (!el || this.tornDown()) return;
        this.intersectionObserver = new IntersectionObserver((entries) => {
          this.inViewport = entries.some((e) => e.isIntersecting);
          this.syncPlaybackState();
        });
        this.intersectionObserver.observe(el);
      }, 0);
    }
  }

  private scheduleIdleVideoMount(): void {
    if (this.tornDown() || this.loadGateOpen()) return;
    const openGate = () => {
      if (this.tornDown()) return;
      this.clearScheduledMount();
      this.loadGateOpen.set(true);
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const ric = (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number })
        .requestIdleCallback;
      this.idleCallbackId = ric(openGate, { timeout: 1000 });
    }
    this.idleTimer = setTimeout(openGate, 1000);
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
      void nav
        .getBattery()
        .then((battery) => {
          if (this.tornDown()) return;
          this.batteryManager = battery;
          this.lowBattery = !battery.charging && battery.level <= 0.2;
          battery.addEventListener?.('levelchange', this.onBatteryUpdate);
          battery.addEventListener?.('chargingchange', this.onBatteryUpdate);
          this.evaluateEnvironment();
        })
        .catch(() => {
          // API batterie non disponible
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
