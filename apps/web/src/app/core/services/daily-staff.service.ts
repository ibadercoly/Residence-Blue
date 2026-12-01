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

/**
 * Accès à la carte « Équipe du jour ». Le serveur recalcule chaque état à
 * partir de la base et de la date de service de Dakar (04:00 → 04:00) : le
 * navigateur n’envoie jamais un statut calculé localement.
 */
@Injectable({ providedIn: 'root' })
export class DailyStaffService {
  private authService: AuthService | null = inject(AuthService, { optional: true });

  readonly overview = signal<DailyStaffOverviewDto | null>(null);
  readonly myStatus = signal<MyStaffDayStatusDto | null>(null);
  readonly techniciansInService = signal<StaffPersonOption[]>([]);
  readonly loading = signal<boolean>(false);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  private lastStatusUserId: string | null = null;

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
      throw new Error(message);
    }
    return data as T;
  }

  async loadOverview(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      this.overview.set(await this.request<DailyStaffOverviewDto>('/api/equipe-du-jour'));
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Impossible de charger l’équipe du jour.',
      );
    } finally {
      this.loading.set(false);
    }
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

  async addAbsence(userId: string): Promise<void> {
    await this.mutate('/api/equipe-du-jour/absences', { userId }, 'Absence enregistrée.');
  }

  async addReplacement(userId: string): Promise<void> {
    await this.mutate(
      '/api/equipe-du-jour/remplacants',
      { userId },
      'Remplaçant ajouté pour aujourd’hui.',
    );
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
      await this.loadOverview();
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
      await this.loadOverview();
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
