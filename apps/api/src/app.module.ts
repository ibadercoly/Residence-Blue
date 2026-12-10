import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { RoomEventsModule } from './rooms/room-events.module';
import { RoomsModule } from './rooms/rooms.module';
import { HealthModule } from './health/health.module';
import { GuestsModule } from './guests/guests.module';
import { ReservationsModule } from './reservations/reservations.module';
import { SettingsModule } from './settings/settings.module';
import { RestaurantModule } from './restaurant/restaurant.module';
import { BillingModule } from './billing/billing.module';
import { AccueilModule } from './accueil/accueil.module';
import { RapportsModule } from './rapports/rapports.module';
import { AdministrationModule } from './administration/administration.module';
import { NotificationsModule } from './notifications/notifications.module';
import { DailyStaffModule } from './daily-staff/daily-staff.module';
import { ShiftsModule } from './shifts/shifts.module';
import { TariffsModule } from './tariffs/tariffs.module';
import { SeminarModule } from './seminar/seminar.module';
import { MeteoModule } from './meteo/meteo.module';
import { ChatModule } from './chat/chat.module';
import { AuditModule } from './common/audit/audit.module';
import { RolesGuard } from './common/guards/roles.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { ModuleStatusGuard } from './common/guards/module-status.guard';
import { StaffAvailabilityGuard } from './common/guards/staff-availability.guard';
import { SecurityTestController } from './security-test/security-test.controller';
import { CryptoService } from './common/security/crypto.service';
import { ServerModuleConfigService } from './common/services/server-module-config.service';

// Les routes de test ne sont enregistrées que dans l'environnement de tests.
const securityTestControllers = process.env.NODE_ENV === 'test' ? [SecurityTestController] : [];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuditModule,
    AuthModule,
    RoomEventsModule,
    HealthModule,
    RoomsModule,
    GuestsModule,
    ReservationsModule,
    SettingsModule,
    RestaurantModule,
    BillingModule,
    AccueilModule,
    RapportsModule,
    AdministrationModule,
    NotificationsModule,
  DailyStaffModule,
    ShiftsModule,
    TariffsModule,
    SeminarModule,
    MeteoModule,
    ChatModule,
  ],
  controllers: securityTestControllers,
  providers: [
    CryptoService,
    ServerModuleConfigService,
    {
      provide: APP_GUARD,
      useClass: ModuleStatusGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: StaffAvailabilityGuard,
    },
  ],
})
export class AppModule {}
