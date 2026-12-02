import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

export interface StaffOverviewChangedEvent {
  reason: string;
  date?: string;
  timestamp: string;
}

@Injectable()
export class StaffEventsService {
  private readonly ordersReleasedSubject = new Subject<string[]>();
  private readonly roomsReleasedSubject = new Subject<string[]>();
  private readonly overviewChangedSubject = new Subject<StaffOverviewChangedEvent>();

  readonly ordersReleased$ = this.ordersReleasedSubject.asObservable();
  readonly roomsReleased$ = this.roomsReleasedSubject.asObservable();
  readonly overviewChanged$ = this.overviewChangedSubject.asObservable();

  emitOrdersReleased(orderIds: string[]): void {
    if (orderIds.length > 0) this.ordersReleasedSubject.next(orderIds);
  }

  emitRoomsReleased(roomIds: string[]): void {
    if (roomIds.length > 0) this.roomsReleasedSubject.next(roomIds);
  }

  emitOverviewChanged(reason: string, date?: string): void {
    this.overviewChangedSubject.next({
      reason,
      date,
      timestamp: new Date().toISOString(),
    });
  }
}
