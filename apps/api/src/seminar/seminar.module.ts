import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { TariffsModule } from '../tariffs/tariffs.module';
import { SeminarController } from './seminar.controller';
import { SeminarService } from './seminar.service';

@Module({
  imports: [PrismaModule, TariffsModule],
  controllers: [SeminarController],
  providers: [SeminarService],
  exports: [SeminarService],
})
export class SeminarModule {}
