import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuthModule } from '../auth/auth.module';
import { DailyStaffController } from './daily-staff.controller';
import { DailyStaffService } from './daily-staff.service';
import { StaffEventsService } from './staff-events.service';

@Module({
  imports: [PrismaModule, NotificationsModule, AuthModule],
  controllers: [DailyStaffController],
  providers: [DailyStaffService, StaffEventsService],
  exports: [DailyStaffService, StaffEventsService],
})
export class DailyStaffModule {}
