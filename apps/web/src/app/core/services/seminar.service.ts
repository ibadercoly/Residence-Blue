import { Injectable, computed, inject, signal } from '@angular/core';
import {
  SeminarAccueilTodayDto,
  SeminarBookingDto,
  SeminarCatalogPricesDto,
  SeminarKitchenTodayDto,
  SeminarLunchOption,
  SeminarQuoteResponseDto,
  hasScreenAccess,
  hasSpecialPermission,
  isDirectorAccount,
} from '@residence-blue/shared';
import { AuthService } from './auth.service';

export interface CreateSeminarBookingPayload {
  guestId?: string;
  clientName?: string;
  clientPhone?: string;
  billingNinea?: string;
  subject?: string;
  startDate: string;
  endDate: string;
  participantsCount: number;
  coffeeBreak: boolean;
  lunchOption: SeminarLunchOption;
  status?: 'PROVISIONAL' | 'CONFIRMED';
  overrideTotalFcfa?: number;
  priceOverrideReason?: string;
}

export interface UpdateSeminarBookingPayload {
  guestId?: string;
  clientName?: string;
  clientPhone?: string;
  billingNinea?: string;
  subject?: string;
  startDate?: string;
  endDate?: string;
  participantsCount?: number;
  coffeeBreak?: boolean;
  lunchOption?: SeminarLunchOption;
  overrideTotalFcfa?: number;
  priceOverrideReason?: string;
}

export interface SeminarGuestOption {
  id: string;
  fullName: string;
  companyName?: string | null;
  phone?: string | null;
}

const CATALOG_CACHE_KEY = 'rb_seminar_catalog_cache_v1';
const MONTH_CACHE_PREFIX = 'rb_seminar_month_cache_v1_';

@Injectable({
  providedIn: 'root',
})
export class SeminarService {
  private readonly authService = inject(AuthService, { optional: true });

  readonly bookings = signal<SeminarBookingDto[]>([]);
  readonly catalogPrices = signal<SeminarCatalogPricesDto>({
    roomPriceFcfa: null,
    coffeePriceFcfa: null,
    lunchMenuPriceFcfa: null,
    lunchBuffetPriceFcfa: null,
  });
  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  readonly isDirector = computed(() => {
    const user = this.authService?.currentUser();
    return user ? isDirectorAccount(user) : false;
  });

  readonly canViewAmounts = computed(() => {
    const user = this.authService?.currentUser() ?? null;
    if (!user) return false;
    return isDirectorAccount(user) || hasSpecialPermission(user, 'voir_montants');
  });

  readonly canWritePlanning = computed(() => {
    const user = this.authService?.currentUser() ?? null;
    if (!user) return false;
    return isDirectorAccount(user) || hasScreenAccess(user, 'planning', 'ECRITURE');
  });

  private buildHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...(this.authService ? this.authService.getAuthHeaders() : {}),
    };
  }

  /** BUG-037 : passe par authService.authenticatedFetch (credentials: include + refresh sur 401) */
  private async apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
    if (this.authService && typeof this.authService.authenticatedFetch === 'function') {
      return this.authService.authenticatedFetch(input, init);
    }
    return fetch(input, {
      credentials: 'include',
      ...init,
    });
  }

  private async extractError(res: Response, fallback: string): Promise<string> {
    try {
      const body = await res.json();
      if (Array.isArray(body?.message)) return body.message.join(' • ');
      if (typeof body?.message === 'string' && body.message.trim().length > 0) {
        return body.message;
      }
    } catch {
      // Ignorer
    }
    return fallback;
  }

  clearMessages(): void {
    this.errorMessage.set(null);
    this.successMessage.set(null);
  }

  async loadCatalog(): Promise<SeminarCatalogPricesDto> {
    try {
      const res = await this.apiFetch('/api/seminar-bookings/catalog', {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (res.ok) {
        const data = (await res.json()) as SeminarCatalogPricesDto;
        this.catalogPrices.set(data);
        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(data));
          } catch {
            // Quota ignoré
          }
        }
        return data;
      }
    } catch {
      if (typeof localStorage !== 'undefined') {
        try {
          const cached = localStorage.getItem(CATALOG_CACHE_KEY);
          if (cached) {
            const parsed = JSON.parse(cached) as SeminarCatalogPricesDto;
            this.catalogPrices.set(parsed);
            return parsed;
          }
        } catch {
          // Ignorer
        }
      }
    }
    return this.catalogPrices();
  }

  async loadMonth(monthIso: string): Promise<SeminarBookingDto[]> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const qs = new URLSearchParams({ month: monthIso, includeCancelled: 'false' });
      const res = await this.apiFetch(`/api/seminar-bookings?${qs.toString()}`, {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (!res.ok) {
        this.errorMessage.set(
          await this.extractError(res, 'Impossible de charger le calendrier de la salle.'),
        );
        return this.bookings();
      }
      const list = (await res.json()) as SeminarBookingDto[];
      this.bookings.set(list);
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(`${MONTH_CACHE_PREFIX}${monthIso}`, JSON.stringify(list));
        } catch {
          // Ignorer
        }
      }
      return list;
    } catch {
      if (typeof localStorage !== 'undefined') {
        try {
          const cached = localStorage.getItem(`${MONTH_CACHE_PREFIX}${monthIso}`);
          if (cached) {
            const parsed = JSON.parse(cached) as SeminarBookingDto[];
            this.bookings.set(parsed);
            return parsed;
          }
        } catch {
          // Ignorer
        }
      }
      this.errorMessage.set('Serveur inaccessible : affichage des données en cache.');
      return this.bookings();
    } finally {
      this.loading.set(false);
    }
  }

  async fetchQuote(params: {
    startDate: string;
    endDate: string;
    participantsCount: number;
    coffeeBreak: boolean;
    lunchOption: SeminarLunchOption;
    excludeBookingId?: string;
  }): Promise<SeminarQuoteResponseDto | null> {
    try {
      const qs = new URLSearchParams({
        startDate: params.startDate,
        endDate: params.endDate,
        participantsCount: String(Math.max(1, Math.round(params.participantsCount))),
        coffeeBreak: params.coffeeBreak ? 'true' : 'false',
        lunchOption: params.lunchOption,
      });
      if (params.excludeBookingId) {
        qs.set('excludeBookingId', params.excludeBookingId);
      }
      const res = await this.apiFetch(`/api/seminar-bookings/quote?${qs.toString()}`, {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (!res.ok) return null;
      return (await res.json()) as SeminarQuoteResponseDto;
    } catch {
      return null;
    }
  }

  async createBooking(
    payload: CreateSeminarBookingPayload,
  ): Promise<{ ok: boolean; booking?: SeminarBookingDto; error?: string }> {
    this.saving.set(true);
    this.clearMessages();
    try {
      const res = await this.apiFetch('/api/seminar-bookings', {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const msg = await this.extractError(res, 'Impossible d’enregistrer la réservation de salle.');
        this.errorMessage.set(msg);
        return { ok: false, error: msg };
      }
      const created = (await res.json()) as SeminarBookingDto;
      this.bookings.update((arr) =>
        [...arr.filter((b) => b.id !== created.id), created].sort((a, b) =>
          a.startDate.localeCompare(b.startDate),
        ),
      );
      this.successMessage.set('Réservation de la salle de séminaire enregistrée.');
      return { ok: true, booking: created };
    } catch {
      const msg = 'Erreur réseau lors de l’enregistrement.';
      this.errorMessage.set(msg);
      return { ok: false, error: msg };
    } finally {
      this.saving.set(false);
    }
  }

  async updateBooking(
    id: string,
    payload: UpdateSeminarBookingPayload,
  ): Promise<{ ok: boolean; booking?: SeminarBookingDto; error?: string }> {
    this.saving.set(true);
    this.clearMessages();
    try {
      const res = await this.apiFetch(`/api/seminar-bookings/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: this.buildHeaders(),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const msg = await this.extractError(res, 'Modification impossible.');
        this.errorMessage.set(msg);
        return { ok: false, error: msg };
      }
      const updated = (await res.json()) as SeminarBookingDto;
      this.bookings.update((arr) =>
        arr.map((b) => (b.id === updated.id ? updated : b)).sort((a, b) =>
          a.startDate.localeCompare(b.startDate),
        ),
      );
      this.successMessage.set('Réservation mise à jour.');
      return { ok: true, booking: updated };
    } catch {
      const msg = 'Erreur réseau lors de la modification.';
      this.errorMessage.set(msg);
      return { ok: false, error: msg };
    } finally {
      this.saving.set(false);
    }
  }

  async confirmBooking(
    id: string,
  ): Promise<{ ok: boolean; booking?: SeminarBookingDto; error?: string }> {
    this.saving.set(true);
    this.clearMessages();
    try {
      const res = await this.apiFetch(`/api/seminar-bookings/${encodeURIComponent(id)}/confirm`, {
        method: 'POST',
        headers: this.buildHeaders(),
      });
      if (!res.ok) {
        const msg = await this.extractError(res, 'Confirmation impossible.');
        this.errorMessage.set(msg);
        return { ok: false, error: msg };
      }
      const updated = (await res.json()) as SeminarBookingDto;
      this.bookings.update((arr) => arr.map((b) => (b.id === updated.id ? updated : b)));
      this.successMessage.set('Réservation confirmée.');
      return { ok: true, booking: updated };
    } catch {
      const msg = 'Erreur réseau lors de la confirmation.';
      this.errorMessage.set(msg);
      return { ok: false, error: msg };
    } finally {
      this.saving.set(false);
    }
  }

  async cancelBooking(
    id: string,
    reason: string,
  ): Promise<{ ok: boolean; booking?: SeminarBookingDto; error?: string }> {
    this.saving.set(true);
    this.clearMessages();
    try {
      const res = await this.apiFetch(`/api/seminar-bookings/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) {
        const msg = await this.extractError(res, 'Annulation impossible.');
        this.errorMessage.set(msg);
        return { ok: false, error: msg };
      }
      const updated = (await res.json()) as SeminarBookingDto;
      this.bookings.update((arr) => arr.filter((b) => b.id !== updated.id));
      this.successMessage.set('Réservation annulée et jours libérés.');
      return { ok: true, booking: updated };
    } catch {
      const msg = 'Erreur réseau lors de l’annulation.';
      this.errorMessage.set(msg);
      return { ok: false, error: msg };
    } finally {
      this.saving.set(false);
    }
  }

  async invoiceBooking(
    id: string,
  ): Promise<{ ok: boolean; invoiceId?: string; booking?: SeminarBookingDto; error?: string }> {
    this.saving.set(true);
    this.clearMessages();
    try {
      const res = await this.apiFetch(`/api/seminar-bookings/${encodeURIComponent(id)}/invoice`, {
        method: 'POST',
        headers: this.buildHeaders(),
      });
      if (!res.ok) {
        const msg = await this.extractError(res, 'Impossible de générer la facture.');
        this.errorMessage.set(msg);
        return { ok: false, error: msg };
      }
      const body = await res.json();
      const updatedBooking = body?.booking as SeminarBookingDto | undefined;
      const invoiceId = body?.invoice?.id || updatedBooking?.invoiceId || undefined;
      if (updatedBooking) {
        this.bookings.update((arr) =>
          arr.map((b) => (b.id === updatedBooking.id ? updatedBooking : b)),
        );
      }
      this.successMessage.set('Facture créée dans Facturation.');
      return { ok: true, invoiceId, booking: updatedBooking };
    } catch {
      const msg = 'Erreur réseau lors de la facturation.';
      this.errorMessage.set(msg);
      return { ok: false, error: msg };
    } finally {
      this.saving.set(false);
    }
  }

  async fetchKitchenToday(): Promise<SeminarKitchenTodayDto | null> {
    try {
      const res = await this.apiFetch('/api/seminar-bookings/kitchen/today', {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (!res.ok) return null;
      return (await res.json()) as SeminarKitchenTodayDto;
    } catch {
      return null;
    }
  }

  async fetchAccueilToday(): Promise<SeminarAccueilTodayDto | null> {
    try {
      const res = await this.apiFetch('/api/seminar-bookings/accueil/today', {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (!res.ok) return null;
      return (await res.json()) as SeminarAccueilTodayDto;
    } catch {
      return null;
    }
  }

  async searchGuests(query: string): Promise<SeminarGuestOption[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    try {
      const res = await this.apiFetch(`/api/guests?search=${encodeURIComponent(q)}`, {
        method: 'GET',
        headers: this.buildHeaders(),
      });
      if (!res.ok) return [];
      const body = await res.json();
      const raw = Array.isArray(body) ? body : Array.isArray(body?.items) ? body.items : [];
      return raw.slice(0, 5).map((g: any) => ({
        id: g.id,
        fullName: g.fullName || `${g.firstName || ''} ${g.lastName || ''}`.trim(),
        companyName: g.companyName || null,
        phone: g.phone || null,
      }));
    } catch {
      return [];
    }
  }
}
