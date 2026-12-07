import { Injectable, effect, inject, signal } from '@angular/core';
import { REAL_HOTEL_IDENTITY } from '@residence-blue/shared';
import { AuthService } from './auth.service';
import { IdbService } from '../offline/idb.service';
import { OutboxService } from '../offline/outbox.service';

export interface HotelSettings {
  hotelName: string;
  legalName: string;
  tagline: string;
  city: string;
  neighborhood: string;
  country: string;
  fullAddress: string;
  ninea: string;
  rccm: string;
  supportPhone: string;
  secondaryPhones?: string | null;
  supportEmail: string;
  roomCount: number;
  restaurantName: string;
  currency: string;
  vatRatePercent: number; // 10% taux réduit hôtellerie au Sénégal
  serviceRatePercent?: number | null;
  tourismTaxPerNightPerPerson: number; // 1000 FCFA
  tourismTaxIncludesChildren: boolean;
  discountThresholdPercent?: number | null;
  invoiceLogoPath?: string | null;
}

interface CachedHotelSettings extends HotelSettings {
  id: 'default';
}

function optionalInject<T>(token: abstract new (...args: never[]) => T): T | null {
  try {
    return inject(token, { optional: true });
  } catch {
    return null;
  }
}

@Injectable({
  providedIn: 'root'
})
export class HotelSettingsService {
  private readonly authService: AuthService | null;
  private readonly idbService = optionalInject(IdbService);
  private readonly outboxService = optionalInject(OutboxService);
  // Paramètres par défaut de la Résidence Blue à Grand Standing, Thiès
  // Source de vérité paramétrable (AGENTS.md & ADAPTATION-THIES.md)
  private readonly _settings = signal<HotelSettings>({
    hotelName: 'Résidence Blue',
    legalName: 'Résidence Blue S.A.R.L.',
    tagline: 'Hôtel Boutique • Grand Standing, Thiès',
    city: 'Thiès',
    neighborhood: 'Grand Standing',
    country: 'Sénégal',
    fullAddress: REAL_HOTEL_IDENTITY.fullAddress,
    ninea: REAL_HOTEL_IDENTITY.ninea,
    rccm: 'SN-THS-2021-B-114',
    supportPhone: REAL_HOTEL_IDENTITY.supportPhone,
    supportEmail: REAL_HOTEL_IDENTITY.supportEmail,
    roomCount: 12,
    restaurantName: 'La Teranga',
    currency: 'XOF',
    vatRatePercent: 10,
    tourismTaxPerNightPerPerson: 1000,
    tourismTaxIncludesChildren: false
  });

  readonly settings = this._settings.asReadonly();

  constructor(authServiceOverride?: AuthService) {
    let injectedAuth: AuthService | null = null;
    try {
      injectedAuth = inject(AuthService, { optional: true });
    } catch {
      injectedAuth = null;
    }
    this.authService = authServiceOverride ?? injectedAuth;
    this.fetchFromServer();
    try {
      effect(() => {
        if (this.authService?.isAuthenticated()) {
          void this.fetchFromServer();
        }
      });
    } catch {
      // Hors contexte d'injection Angular (tests unitaires)
    }
  }

  async fetchFromServer(): Promise<void> {
    const cached = await this.idbService?.get<CachedHotelSettings>('hotelSettings', 'default').catch(() => undefined);
    if (cached) {
      const settings = { ...cached };
      delete (settings as Partial<CachedHotelSettings>).id;
      this._settings.update((current) => ({ ...current, ...settings }));
    }
    if (typeof fetch === 'undefined') return;
    try {
      const res =
        this.authService && typeof this.authService.authenticatedFetch === 'function'
          ? await this.authService.authenticatedFetch('/api/hotel-settings', { method: 'GET' })
          : await fetch('/api/hotel-settings', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (data && data.hotelName) {
          this._settings.update((curr) => ({ ...curr, ...data }));
          await this.cacheSettings(this._settings());
        }
      }
    } catch {}
  }

  get supportPhone(): string {
    return this._settings().supportPhone;
  }

  get supportPhoneLink(): string {
    return `tel:${this.supportPhone.replace(/\s+/g, '')}`;
  }

  async updateSettings(partial: Partial<HotelSettings>): Promise<{ settings: HotelSettings; syncPending: boolean }> {
    const idempotencyKey = crypto.randomUUID();
    let response: Response;
    try {
      if (typeof fetch === 'undefined') throw new Error('Connexion indisponible');
      const init: RequestInit = {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
          ...(this.authService ? this.authService.getAuthHeaders() : {}),
        },
        body: JSON.stringify(partial),
      };
      response =
        this.authService && typeof this.authService.authenticatedFetch === 'function'
          ? await this.authService.authenticatedFetch('/api/hotel-settings', init)
          : await fetch('/api/hotel-settings', init);
    } catch {
      if (!this.idbService || !this.outboxService) {
        throw new Error('Enregistrement impossible : stockage hors ligne indisponible.');
      }
      this._settings.update((current) => ({ ...current, ...partial }));
      await this.cacheSettings(this._settings());
      await this.outboxService.enqueue(
        'PATCH_HOTEL_SETTINGS',
        '/api/hotel-settings',
        partial,
        idempotencyKey,
      );
      return { settings: this._settings(), syncPending: true };
    }

    if (!response.ok) {
      throw new Error(response.status === 403
        ? 'Cette action est réservée à la direction.'
        : 'Les paramètres n’ont pas pu être enregistrés. Réessayez.');
    }
    const saved = await response.json() as HotelSettings;
    this._settings.update((current) => ({ ...current, ...saved }));
    await this.cacheSettings(this._settings());
    return { settings: this._settings(), syncPending: false };
  }

  private async cacheSettings(settings: HotelSettings): Promise<void> {
    await this.idbService?.put('hotelSettings', { id: 'default', ...settings } satisfies CachedHotelSettings).catch(() => {});
  }
}
