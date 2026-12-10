import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { RoomStatus as SharedRoomStatus } from '@residence-blue/shared';

export interface RoomStatusBroadcastPayload {
  roomId: string;
  roomNumber: string;
  status: SharedRoomStatus;
  previousStatus: SharedRoomStatus;
  reason?: string | null;
  stayCleaningRequested?: boolean;
  stayCleaningRequestedAt?: string | null;
  stayCleaningCompletedAt?: string | null;
}

/**
 * Bus interne global d'événements d'état de chambre (BUG-022).
 * Permet à ReservationsService, BillingService, RoomInterventionsService et DailyStaffService
 * de diffuser instantanément tout changement d'état de chambre sur le flux SSE /api/rooms/stream
 * sans créer de dépendances circulaires entre modules.
 */
@Injectable()
export class RoomEventsService {
  private readonly statusSubject = new Subject<RoomStatusBroadcastPayload>();

  readonly statusChanged$: Observable<RoomStatusBroadcastPayload> =
    this.statusSubject.asObservable();

  emitRoomStatus(payload: RoomStatusBroadcastPayload): void {
    this.statusSubject.next(payload);
  }
}
