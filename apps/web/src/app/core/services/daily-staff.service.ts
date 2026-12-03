import { Injectable, inject, signal } from '@angular/core';
import {
  DailyStaffOverviewDto,
  MyStaffDayStatusDto,
  NOT_PLANNED_TODAY_MESSAGE,
} from '@residence-blue/shared';
import { AuthService } from './auth.service';

export interface StaffPersonOption {
  id: string;
  fullName: string;
}

export interface AddReplacementPayload {
  userId: string;
  replacedShiftId?: string;
  date?: string;
  heureDebut?: string;
  heureFin?: string;
  confirmDoubleShift?: boolean;
}

export interface AddReplacementResult {
  ok: boolean;
  requiresConfirmation?: boolean;
  confirmationMessage?: string;
}

/**
 * Accès à la carte « Équipe du jour ». Le serveur recalcule chaque état à
 * partir du Planning de l'équipe (`WorkShift`) et de l'heure officielle de Dakar :
 * le navigateur n’envoie jamais un statut calculé localement.
 */
@Injectable({ providedIn: 'root' })
export class DailyStaffService {
  private authService: AuthService | null = inject(AuthService, { optional: true });

  readonly overview = signal<DailyStaffOverviewDto | null>(null);
  readonly dayMode = signal<'today' | 'tomorrow'>('today');
  readonly myStatus = signal<MyStaffDayStatusDto | null>(null);
  readonly techniciansInService = signal<StaffPersonOption[]>([]);
  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly sseConnected = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  private lastStatusUserId: string | null = null;
  private sseAbort: AbortController | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  resetMyStatus(): void {
    this.lastStatusUserId = null;
    this.myStatus.set(null);
  }

  private async request<T>(url: string, init?: RequestInit): Promise<T> {
    if (!this.authService) {
      throw new Error('Service d’authentification indisponible.');
    }
    const res = await this.authService.authenticatedFetch(url, init);
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const message =
        typeof data?.message === 'string'
          ? data.message
          : Array.isArray(data?.message)
            ? data.message[0]
            : 'Une erreur est survenue.';
      const err: any = new Error(message);
      err.status = res.status;
      err.code = data?.code;
      throw err;
    }
    return data as T;
  }

  async loadOverview(day: 'today' | 'tomorrow' = this.dayMode()): Promise<void> {
    this.dayMode.set(day);
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const query = day === 'tomorrow' ? '?day=tomorrow' : '';
      this.overview.set(
        await this.request<DailyStaffOverviewDto>(`/api/equipe-du-jour${query}`),
      );
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible de charger l’équipe du jour.',
      );
    } finally {
      this.loading.set(false);
    }
  }

  /** Flux SSE temps réel pour actualiser la carte (< 2 s sans recharger la page). */
  connectOverviewStream(): void {
    this.disconnectOverviewStream();
    if (!this.authService || typeof fetch === 'undefined') return;
    if (!this.authService.isAuthenticated()) return;

    const controller = new AbortController();
    this.sseAbort = controller;

    const connectLoop = async () => {
      if (controller.signal.aborted) return;
      try {
        const headers: Record<string, string> = {
          Accept: 'text/event-stream',
          ...(this.authService?.getAuthHeaders() ?? {}),
        };
        const res =
          this.authService && typeof this.authService.authenticatedFetch === 'function'
            ? await this.authService.authenticatedFetch('/api/equipe-du-jour/stream', {
                method: 'GET',
                headers: { Accept: 'text/event-stream' },
                signal: controller.signal,
              })
            : await fetch('/api/equipe-du-jour/stream', {
                method: 'GET',
                credentials: 'include',
                headers,
                signal: controller.signal,
              });
        if (res.status === 401 || res.status === 403 || !res.ok || !res.body) {
          this.sseConnected.set(false);
          if (res.status !== 401 && res.status !== 403) {
            this.scheduleReconnect(controller, connectLoop);
          }
          return;
        }
        this.sseConnected.set(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const dataMatch = frame.match(/^data:\s*(.+)$/m);
            if (!dataMatch) continue;
            try {
              const evt = JSON.parse(dataMatch[1]);
              if (evt?.type === 'OVERVIEW_CHANGED') {
                void this.loadOverview(this.dayMode());
              }
            } catch {
              // Trame SSE ignorée
            }
          }
        }
      } catch {
        // Reconnexion silencieuse si la session est encore active
      } finally {
        if (this.sseAbort === controller && !controller.signal.aborted) {
          this.sseConnected.set(false);
          this.scheduleReconnect(controller, connectLoop);
        }
      }
    };

    void connectLoop();
  }

  disconnectOverviewStream(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sseAbort) {
      this.sseAbort.abort();
      this.sseAbort = null;
    }
    this.sseConnected.set(false);
  }

  private scheduleReconnect(controller: AbortController, retryFn: () => Promise<void>): void {
    if (controller.signal.aborted) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (!controller.signal.aborted && this.sseAbort === controller) {
        void retryFn();
      }
    }, 2500);
  }

  async getMyStatus(): Promise<MyStaffDayStatusDto> {
    const uid = this.authService?.currentUser()?.id ?? null;
    if (uid !== this.lastStatusUserId) {
      this.lastStatusUserId = uid;
      this.myStatus.set(null);
    }
    const status = await this.request<MyStaffDayStatusDto>('/api/equipe-du-jour/moi');
    this.myStatus.set(status);
    return status;
  }

  async loadTechniciansInService(): Promise<StaffPersonOption[]> {
    try {
      const data = await this.request<{ serviceDate: string; technicians: StaffPersonOption[] }>(
        '/api/equipe-du-jour/techniciens-en-service',
      );
      const list = Array.isArray(data?.technicians) ? data.technicians : [];
      this.techniciansInService.set(list);
      return list;
    } catch {
      return this.techniciansInService();
    }
  }

  async addAbsence(input: string | { userId?: string; shiftId?: string; date?: string }): Promise<void> {
    const payload = typeof input === 'string' ? { userId: input } : input;
    const body = {
      ...payload,
      date: payload.date ?? this.overview()?.serviceDate,
    };
    await this.mutate('/api/equipe-du-jour/absences', body, 'Absence enregistrée.');
  }

  async addReplacement(input: string | AddReplacementPayload): Promise<AddReplacementResult> {
    const payload: AddReplacementPayload =
      typeof input === 'string' ? { userId: input } : input;
    const body: AddReplacementPayload = {
      ...payload,
      date: payload.date ?? this.overview()?.serviceDate,
    };
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.request('/api/equipe-du-jour/remplacants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      this.successMessage.set('Remplaçant ajouté au planning.');
      await this.loadOverview(this.dayMode());
      return { ok: true };
    } catch (err: any) {
      if (
        err?.status === 409 &&
        (err?.code === 'DOUBLE_SHIFT_CONFIRM_REQUIRED' ||
          /double service/i.test(String(err?.message || '')))
      ) {
        return {
          ok: false,
          requiresConfirmation: true,
          confirmationMessage: err.message,
        };
      }
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible d’ajouter le remplaçant.',
      );
      throw err;
    } finally {
      this.saving.set(false);
    }
  }

  async updateDayShiftHours(
    shiftId: string,
    hours: { heureDebut: string; heureFin: string },
  ): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.request(`/api/equipe-du-jour/services/${encodeURIComponent(shiftId)}/horaires`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(hours),
      });
      this.successMessage.set('Horaires du service mis à jour.');
      await this.loadOverview(this.dayMode());
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible de modifier ces horaires.',
      );
      throw err;
    } finally {
      this.saving.set(false);
    }
  }

  /** Déclaration « Je ne viendrai pas » : retire uniquement l'accès de l'employé connecté. */
  async declareUnavailable(): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.request('/api/equipe-du-jour/indisponibilite', { method: 'POST' });
      const prev = this.myStatus();
      if (prev) {
        this.myStatus.set({
          ...prev,
          status: 'ABSENT',
          inService: false,
          inServiceForNew: false,
          hasCancelableShiftToday: false,
          message: NOT_PLANNED_TODAY_MESSAGE,
          activeTaskCount: 0,
        });
      }
      this.successMessage.set('Indisponibilité signalée à la réception et à la direction.');
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible de signaler cette indisponibilité.',
      );
      throw err;
    } finally {
      this.saving.set(false);
    }
  }

  async endMyDay(): Promise<{ ok: boolean; releasedOrders: number }> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      const res = await this.request<{ ok: boolean; serviceDate: string; releasedOrders: number }>(
        '/api/equipe-du-jour/fin-de-journee',
        { method: 'POST' },
      );
      const prev = this.myStatus();
      if (prev) {
        this.myStatus.set({
          ...prev,
          status: 'JOURNEE_TERMINEE',
          inService: false,
          inServiceForNew: false,
          hasCancelableShiftToday: false,
          message: NOT_PLANNED_TODAY_MESSAGE,
          activeTaskCount: 0,
        });
      }
      this.successMessage.set('Votre journée est terminée.');
      return { ok: true, releasedOrders: Number(res?.releasedOrders ?? 0) };
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible de terminer la journée.',
      );
      throw err;
    } finally {
      this.saving.set(false);
    }
  }

  async assignCleaningRoom(roomId: string, housekeeperId: string | null): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.request(`/api/equipe-du-jour/chambres/${encodeURIComponent(roomId)}/confier`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ housekeeperId }),
      });
      this.successMessage.set(
        housekeeperId ? 'Chambre confiée à la personne choisie.' : 'Chambre remise en partage.',
      );
      await this.loadOverview(this.dayMode());
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible de confier cette chambre.',
      );
      throw err;
    } finally {
      this.saving.set(false);
    }
  }

  private async mutate(url: string, body: unknown, success: string): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    try {
      await this.request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      this.successMessage.set(success);
      await this.loadOverview(this.dayMode());
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible d’enregistrer cette modification.',
      );
      throw err;
    } finally {
      this.saving.set(false);
    }
  }
}
