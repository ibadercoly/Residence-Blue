import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsUUID,
  Matches,
} from 'class-validator';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class OverviewQueryDto {
  @IsOptional()
  @Transform(trimString)
  @IsIn(['today', 'tomorrow'], { message: "La journée doit être 'today' ou 'tomorrow'." })
  day?: 'today' | 'tomorrow';
}

export class StaffTargetUserDto {
  @IsOptional()
  @IsUUID('4', { message: "L'identifiant du compte est invalide." })
  userId?: string;

  @IsOptional()
  @IsUUID('4', { message: "L'identifiant du service est invalide." })
  shiftId?: string;

  @IsOptional()
  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, { message: 'La date doit être au format YYYY-MM-DD.' })
  date?: string;
}

export class DashboardReplacementDto {
  @IsUUID('4', { message: "L'identifiant du compte est invalide." })
  userId!: string;

  @IsOptional()
  @IsUUID('4', { message: "L'identifiant du service remplacé est invalide." })
  replacedShiftId?: string;

  @IsOptional()
  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, { message: 'La date doit être au format YYYY-MM-DD.' })
  date?: string;

  @IsOptional()
  @Transform(trimString)
  @Matches(HH_MM_PATTERN, { message: "L'heure de début doit être au format HH:MM." })
  heureDebut?: string;

  @IsOptional()
  @Transform(trimString)
  @Matches(HH_MM_PATTERN, { message: "L'heure de fin doit être au format HH:MM." })
  heureFin?: string;

  @IsOptional()
  @IsBoolean()
  confirmDoubleShift?: boolean;
}

export class UpdateDayShiftHoursDto {
  @Transform(trimString)
  @Matches(HH_MM_PATTERN, { message: "L'heure de début doit être au format HH:MM." })
  heureDebut!: string;

  @Transform(trimString)
  @Matches(HH_MM_PATTERN, { message: "L'heure de fin doit être au format HH:MM." })
  heureFin!: string;
}

export class AssignHousekeepingRoomDto {
  /** null ou absent = retirer la personne responsable de la chambre. */
  @IsOptional()
  @IsUUID('4', { message: "L'identifiant du compte Ménage est invalide." })
  housekeeperId?: string | null;
}
