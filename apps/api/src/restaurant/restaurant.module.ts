import { Module } from '@nestjs/common';
import { CuisineController, RestaurantController } from './restaurant.controller';
import { RestaurantService } from './restaurant.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DailyStaffModule } from '../daily-staff/daily-staff.module';

@Module({
  imports: [PrismaModule, AuthModule, NotificationsModule, DailyStaffModule],
  controllers: [RestaurantController, CuisineController],
  providers: [RestaurantService],
  exports: [RestaurantService],
})
export class RestaurantModule {}
