import { Injectable, inject, signal } from '@angular/core';
import {
  ShiftEmployeeSummaryDto,
  ShiftNotificationDto,
  ShiftReplacementRequestDto,
  ShiftTemplateDto,
  WorkShiftDto,
} from '@residence-blue/shared';
import { IdbService } from '../offline/idb.service';
import { NetworkService } from '../offline/network.service';
import { OutboxService } from '../offline/outbox.service';
import { AuthService } from './auth.service';

export interface MyShiftsPayload {
  today: string;
  until: string;
  shifts: WorkShiftDto[];
  incomingRequests: ShiftReplacementRequestDto[];
  outgoingRequests: ShiftReplacementRequestDto[];
}

export interface GlobalShiftsPayload {
  from: string;
  to: string;
  shifts: WorkShiftDto[];
}

@Injectable({ providedIn: 'root' })
export class ShiftsService {
  private readonly authService = inject(AuthService, { optional: true });
  private readonly idbService = inject(IdbService, { optional: true });
  private readonly networkService = inject(NetworkService, { optional: true });
  private readonly outboxService = inject(OutboxService, { optional: true });

  readonly templates = signal<ShiftTemplateDto[]>([]);
  readonly employees = signal<ShiftEmployeeSummaryDto[]>([]);
  readonly colleagues = signal<ShiftEmployeeSummaryDto[]>([]);
  readonly myShiftsData = signal<MyShiftsPayload | null>(null);
  readonly globalShiftsData = signal<GlobalShiftsPayload | null>(null);
  readonly pendingDirectionRequests = signal<ShiftReplacementRequestDto[]>([]);
  readonly shiftNotifications = signal<ShiftNotificationDto[]>([]);

  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly exportingStaffHoursPdf = signal<boolean>(false);
  readonly staffHoursExportError = signal<string | null>(null);

  clearStaffHoursExportError(): void {
    this.staffHoursExportError.set(null);
  }

  /**
   * Télécharge l'export PDF des heures du personnel sur une période (Direction uniquement).
   * L'export est généré par le serveur : il est indisponible hors ligne.
   */
  async downloadStaffHoursPdf(from: string, to: string): Promise<void> {
    if (this.exportingStaffHoursPdf()) return;

    this.staffHoursExportError.set(null);

    if (this.networkService && !this.networkService.isOnline()) {
      this.staffHoursExportError.set(
        'L’export PDF des heures du personnel nécessite une connexion au serveur.',
      );
      return;
    }

    if (!this.authService) {
      this.staffHoursExportError.set('Service d’authentification indisponible.');
      return;
    }

    this.exportingStaffHoursPdf.set(true);
    try {
      const params = new URLSearchParams({ from, to });
      const token = this.authService.getAccessToken?.() ?? null;
      const headers: Record<string, string> = {
        Accept: 'application/octet-stream',
        'ngsw-bypass': 'true',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await this.authService.authenticatedFetch(
        `/api/shifts/staff-hours/export?${params.toString()}`,
        {
          method: 'GET',
          headers,
          credentials: 'include',
          cache: 'no-store',
        },
      );

      if (res.status === 403) {
        this.staffHoursExportError.set(
          'Export réservé à la Direction : vous n’avez pas les droits nécessaires.',
        );
        return;
      }

      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as
          | { message?: string | string[] }
          | null;
        const message = Array.isArray(payload?.message)
          ? payload?.message[0]
          : payload?.message;
        this.staffHoursExportError.set(
          typeof message === 'string' && message.trim().length > 0
            ? message
            : 'Impossible de générer l’export PDF des heures pour cette période.',
        );
        return;
      }

      const buffer = await res.arrayBuffer();
      if (buffer.byteLength === 0) {
        this.staffHoursExportError.set('Le fichier PDF généré est vide.');
        return;
      }

      const headerName = res.headers.get('X-Export-Filename')?.trim();
      const fileName =
        headerName && /^[a-zA-Z0-9_.-]+$/.test(headerName)
          ? headerName
          : `heures-personnel-${from}_${to}.pdf`;

      if (typeof URL !== 'undefined' && typeof document !== 'undefined') {
        const blob = new Blob([buffer], { type: 'application/pdf' });
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = fileName;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
      }
    } catch {
      this.staffHoursExportError.set(
        'Erreur réseau lors du téléchargement de l’export PDF des heures.',
      );
    } finally {
      this.exportingStaffHoursPdf.set(false);
    }
  }

  private async cachePut(key: string, payload: unknown): Promise<void> {
    try {
      if (this.idbService) {
        await this.idbService.put('hotelSettings', { id: key, payload, updatedAt: Date.now() });
      }
    } catch {
      // Cache hors ligne non bloquant
    }
  }

  private async cacheGet<T>(key: string): Promise<T | null> {
    try {
      if (!this.idbService) return null;
      const entry = await this.idbService.get<{ id: string; payload: T }>('hotelSettings', key);
      return entry?.payload ?? null;
    } catch {
      return null;
    }
  }

  private async apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
    if (!this.authService) {
      throw new Error('Service d’authentification indisponible.');
    }
    const headers: Record<string, string> = {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.method && init.method !== 'GET' ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
      ...((init?.headers as Record<string, string> | undefined) ?? {}),
    };
    const res = await this.authService.authenticatedFetch(url, {
      ...init,
      headers,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const message =
        typeof data?.message === 'string'
          ? data.message
          : Array.isArray(data?.message)
            ? data.message[0]
            : 'Une erreur est survenue lors de l’opération.';
      throw new Error(message);
    }
    return data as T;
  }

  async loadTemplates(): Promise<void> {
    const cacheKey = 'shifts_templates';
    try {
      const list = await this.apiRequest<ShiftTemplateDto[]>('/api/shifts/templates');
      this.templates.set(list);
      await this.cachePut(cacheKey, list);
    } catch {
      const cached = await this.cacheGet<ShiftTemplateDto[]>(cacheKey);
      if (cached) this.templates.set(cached);
    }
  }

  async loadColleagues(): Promise<void> {
    const userId = this.authService?.currentUser()?.id || 'anon';
    const cacheKey = `shifts_colleagues_${userId}`;
    try {
      const list = await this.apiRequest<ShiftEmployeeSummaryDto[]>(
        '/api/shifts/employees?sameRole=true',
      );
      this.colleagues.set(list);
      await this.cachePut(cacheKey, list);
    } catch {
      const cached = await this.cacheGet<ShiftEmployeeSummaryDto[]>(cacheKey);
      if (cached) this.colleagues.set(cached);
    }
  }

  async loadEmployees(): Promise<void> {
    const cacheKey = 'shifts_employees_all';
    try {
      const list = await this.apiRequest<ShiftEmployeeSummaryDto[]>('/api/shifts/employees');
      this.employees.set(list);
      await this.cachePut(cacheKey, list);
    } catch {
      const cached = await this.cacheGet<ShiftEmployeeSummaryDto[]>(cacheKey);
      if (cached) this.employees.set(cached);
    }
  }

  async loadMyShifts(): Promise<void> {
    const userId = this.authService?.currentUser()?.id || 'anon';
    const cacheKey = `shifts_my_${userId}`;
    this.loading.set(true);
    try {
      const data = await this.apiRequest<MyShiftsPayload>('/api/shifts/my-shifts');
      this.myShiftsData.set(data);
      await this.cachePut(cacheKey, data);
    } catch (err) {
      const cached = await this.cacheGet<MyShiftsPayload>(cacheKey);
      if (cached) {
        this.myShiftsData.set(cached);
      } else {
        this.errorMessage.set(
          err instanceof Error ? err.message : 'Impossible de charger vos services.',
        );
      }
    } finally {
      this.loading.set(false);
    }
  }

  async loadGlobalShifts(from?: string, to?: string, role?: string): Promise<void> {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (role && role !== 'TOUS') params.set('role', role);
    const qs = params.toString();
    const cacheKey = `shifts_global_${from || 'cur'}_${to || 'cur'}_${role || 'TOUS'}`;
    this.loading.set(true);
    try {
      const data = await this.apiRequest<GlobalShiftsPayload>(
        `/api/shifts${qs ? `?${qs}` : ''}`,
      );
      this.globalShiftsData.set(data);
      await this.cachePut(cacheKey, data);
    } catch (err) {
      const cached = await this.cacheGet<GlobalShiftsPayload>(cacheKey);
      if (cached) {
        this.globalShiftsData.set(cached);
      } else {
        this.errorMessage.set(
          err instanceof Error ? err.message : 'Impossible de charger le planning global.',
        );
      }
    } finally {
      this.loading.set(false);
    }
  }

  async loadPendingDirectionRequests(): Promise<void> {
    if (!this.authService?.isDirector()) {
      this.pendingDirectionRequests.set([]);
      return;
    }
    const cacheKey = 'shifts_pending_dir';
    try {
      const list = await this.apiRequest<ShiftReplacementRequestDto[]>(
        '/api/shifts/replacements/pending',
      );
      this.pendingDirectionRequests.set(list);
      await this.cachePut(cacheKey, list);
    } catch {
      const cached = await this.cacheGet<ShiftReplacementRequestDto[]>(cacheKey);
      if (cached) this.pendingDirectionRequests.set(cached);
    }
  }

  async loadNotifications(): Promise<void> {
    const userId = this.authService?.currentUser()?.id || 'anon';
    const cacheKey = `shifts_notifs_${userId}`;
    try {
      const list = await this.apiRequest<ShiftNotificationDto[]>('/api/shifts/notifications');
      this.shiftNotifications.set(list);
      await this.cachePut(cacheKey, list);
    } catch {
      const cached = await this.cacheGet<ShiftNotificationDto[]>(cacheKey);
      if (cached) this.shiftNotifications.set(cached);
    }
  }

  private async enqueueOffline(type: string, endpoint: string, payload: unknown): Promise<void> {
    if (this.outboxService) {
      await this.outboxService.enqueue(type, endpoint, payload);
    }
  }

  async createShift(payload: {
    employeeId: string;
    date: string;
    templateId?: string;
    heureDebut: string;
    heureFin: string;
    notes?: string;
  }): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      if (this.networkService && !this.networkService.isOnline()) {
        await this.enqueueOffline('POST_SHIFT', '/api/shifts', payload);
        this.successMessage.set('Service enregistré hors ligne (en attente de synchronisation).');
        return true;
      }
      await this.apiRequest<WorkShiftDto>('/api/shifts', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      this.successMessage.set('Service planifié avec succès.');
      return true;
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Erreur lors de la création.');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async updateShift(
    shiftId: string,
    payload: {
      date?: string;
      templateId?: string | null;
      heureDebut?: string;
      heureFin?: string;
      notes?: string;
    },
  ): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      if (this.networkService && !this.networkService.isOnline()) {
        await this.enqueueOffline('PATCH_SHIFT', `/api/shifts/${shiftId}`, payload);
        this.successMessage.set('Modification enregistrée hors ligne (en attente de synchronisation).');
        return true;
      }
      await this.apiRequest<WorkShiftDto>(`/api/shifts/${shiftId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      this.successMessage.set('Horaires mis à jour.');
      return true;
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async deleteShift(shiftId: string): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.apiRequest<{ ok: boolean }>(`/api/shifts/${shiftId}`, { method: 'DELETE' });
      this.successMessage.set('Service annulé.');
      return true;
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Erreur lors de la suppression.');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async markAbsent(shiftId: string): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.apiRequest<WorkShiftDto>(`/api/shifts/${shiftId}/absent`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      this.successMessage.set('Employé marqué absent pour ce service.');
      return true;
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Action impossible.');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async requestReplacement(
    shiftId: string,
    remplacantId: string,
    motif: string,
  ): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      if (this.networkService && !this.networkService.isOnline()) {
        await this.enqueueOffline(
          'POST_SHIFT_REPLACEMENT',
          `/api/shifts/${shiftId}/replacement`,
          { remplacantId, motif },
        );
        this.successMessage.set('Demande enregistrée hors ligne (en attente de synchronisation).');
        return true;
      }
      await this.apiRequest<ShiftReplacementRequestDto>(`/api/shifts/${shiftId}/replacement`, {
        method: 'POST',
        body: JSON.stringify({ remplacantId, motif }),
      });
      this.successMessage.set('Demande de remplacement envoyée à votre collègue.');
      return true;
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible d’envoyer la demande.',
      );
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async acceptReplacement(requestId: string): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.apiRequest<ShiftReplacementRequestDto>(
        `/api/shifts/replacements/${requestId}/accept`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      this.successMessage.set('Remplacement accepté. La Direction doit maintenant valider.');
      return true;
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Impossible d’accepter.');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async refuseReplacement(requestId: string, motif: string): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.apiRequest<ShiftReplacementRequestDto>(
        `/api/shifts/replacements/${requestId}/refuse`,
        { method: 'POST', body: JSON.stringify({ motif }) },
      );
      this.successMessage.set('Demande refusée. Votre collègue a été prévenu.');
      return true;
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Impossible de refuser.');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async approveReplacement(requestId: string): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.apiRequest<any>(`/api/shifts/replacements/${requestId}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      this.successMessage.set('Remplacement approuvé et planning mis à jour.');
      return true;
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Validation impossible.');
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  async rejectReplacement(requestId: string, motif: string): Promise<boolean> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.apiRequest<ShiftReplacementRequestDto>(
        `/api/shifts/replacements/${requestId}/reject`,
        { method: 'POST', body: JSON.stringify({ motif }) },
      );
      this.successMessage.set('Remplacement refusé par la Direction.');
      return true;
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Refus impossible.');
      return false;
    } finally {
      this.saving.set(false);
    }
  }
}
