import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { WorkShiftStatus } from '@residence-blue/shared';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ListShiftsQueryDto {
  @IsOptional()
  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, { message: 'La date doit être au format YYYY-MM-DD.' })
  date?: string;

  @IsOptional()
  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, { message: 'La date de début doit être au format YYYY-MM-DD.' })
  from?: string;

  @IsOptional()
  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, { message: 'La date de fin doit être au format YYYY-MM-DD.' })
  to?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  role?: string;
}

export class CreateShiftDto {
  @IsUUID('4', { message: 'Employé invalide.' })
  employeeId!: string;

  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, { message: 'La date du shift doit être au format YYYY-MM-DD.' })
  date!: string;

  @IsOptional()
  @IsUUID('4', { message: 'Horaire type invalide.' })
  templateId?: string;

  @Transform(trimString)
  @Matches(HH_MM_PATTERN, { message: "L'heure de début doit être au format HH:MM." })
  heureDebut!: string;

  @Transform(trimString)
  @Matches(HH_MM_PATTERN, { message: "L'heure de fin doit être au format HH:MM." })
  heureFin!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500, { message: 'Les notes ne doivent pas dépasser 500 caractères.' })
  notes?: string;
}

export class UpdateShiftDto {
  @IsOptional()
  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, { message: 'La date du shift doit être au format YYYY-MM-DD.' })
  date?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Horaire type invalide.' })
  templateId?: string | null;

  @IsOptional()
  @Transform(trimString)
  @Matches(HH_MM_PATTERN, { message: "L'heure de début doit être au format HH:MM." })
  heureDebut?: string;

  @IsOptional()
  @Transform(trimString)
  @Matches(HH_MM_PATTERN, { message: "L'heure de fin doit être au format HH:MM." })
  heureFin?: string;

  @IsOptional()
  @Transform(trimString)
  @IsIn(['PLANIFIE', 'EN_COURS', 'TERMINE', 'ABSENT', 'REMPLACE'], {
    message: 'Statut de shift invalide.',
  })
  statut?: WorkShiftStatus;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500, { message: 'Les notes ne doivent pas dépasser 500 caractères.' })
  notes?: string;
}

export class CreateReplacementDto {
  @IsUUID('4', { message: 'Collègue remplaçant invalide.' })
  remplacantId!: string;

  @Transform(trimString)
  @IsString({ message: 'Le motif est obligatoire.' })
  @MinLength(3, { message: 'Le motif doit contenir au moins 3 caractères.' })
  @MaxLength(500, { message: 'Le motif ne doit pas dépasser 500 caractères.' })
  motif!: string;
}

export class RefuseReplacementDto {
  @Transform(trimString)
  @IsString({ message: 'Le motif du refus est obligatoire.' })
  @MinLength(3, { message: 'Le motif du refus doit contenir au moins 3 caractères.' })
  @MaxLength(500, { message: 'Le motif du refus ne doit pas dépasser 500 caractères.' })
  motif!: string;
}
