import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DailyStaffModule } from '../daily-staff/daily-staff.module';
import { AuthModule } from '../auth/auth.module';
import { ShiftsController } from './shifts.controller';
import { ShiftsService } from './shifts.service';
import { StaffHoursExportService } from './staff-hours-export.service';

@Module({
  imports: [PrismaModule, NotificationsModule, DailyStaffModule, AuthModule],
  controllers: [ShiftsController],
  providers: [ShiftsService, StaffHoursExportService],
  exports: [ShiftsService],
})
export class ShiftsModule {}
