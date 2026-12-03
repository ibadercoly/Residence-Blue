import { Module } from '@nestjs/common';
import { AdministrationController } from './administration.controller';
import { AdministrationService } from './administration.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { DailyStaffModule } from '../daily-staff/daily-staff.module';
import { CryptoService } from '../common/security/crypto.service';

@Module({
  imports: [PrismaModule, AuthModule, DailyStaffModule],
  controllers: [AdministrationController],
  providers: [AdministrationService, CryptoService],
  exports: [AdministrationService],
})
export class AdministrationModule {}
