import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { TariffsModule } from '../tariffs/tariffs.module';
import { BillingModule } from '../billing/billing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SeminarController } from './seminar.controller';
import { SeminarService } from './seminar.service';

@Module({
  imports: [PrismaModule, TariffsModule, BillingModule, NotificationsModule],
  controllers: [SeminarController],
  providers: [SeminarService],
  exports: [SeminarService],
})
export class SeminarModule {}
