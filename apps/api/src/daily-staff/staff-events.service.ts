import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

@Injectable()
export class StaffEventsService {
  private readonly ordersReleasedSubject = new Subject<string[]>();
  private readonly roomsReleasedSubject = new Subject<string[]>();

  readonly ordersReleased$ = this.ordersReleasedSubject.asObservable();
  readonly roomsReleased$ = this.roomsReleasedSubject.asObservable();

  emitOrdersReleased(orderIds: string[]): void {
    if (orderIds.length > 0) this.ordersReleasedSubject.next(orderIds);
  }

  emitRoomsReleased(roomIds: string[]): void {
    if (roomIds.length > 0) this.roomsReleasedSubject.next(roomIds);
  }
}
