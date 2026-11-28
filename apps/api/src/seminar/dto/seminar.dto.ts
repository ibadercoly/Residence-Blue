import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';

export const ALLOWED_SEMINAR_LUNCH_OPTIONS = ['NONE', 'MENU_1_PLAT', 'BUFFET_2_PLATS'] as const;
export const ALLOWED_SEMINAR_INITIAL_STATUSES = ['PROVISIONAL', 'CONFIRMED'] as const;

export class ListSeminarBookingsQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}$/, { message: 'Le mois doit être au format AAAA-MM.' })
  month?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La date de début doit être au format AAAA-MM-JJ.' })
  from?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La date de fin doit être au format AAAA-MM-JJ.' })
  to?: string;

  @IsOptional()
  @IsString()
  includeCancelled?: string;
}

export class SeminarQuoteQueryDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Date de début invalide (AAAA-MM-JJ).' })
  startDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Date de fin invalide (AAAA-MM-JJ).' })
  endDate!: string;

  @Type(() => Number)
  @IsInt({ message: 'Le nombre de participants doit être un entier.' })
  @Min(1)
  @Max(500)
  participantsCount!: number;

  @IsOptional()
  @IsString()
  coffeeBreak?: string;

  @IsOptional()
  @IsString()
  @IsIn(ALLOWED_SEMINAR_LUNCH_OPTIONS)
  lunchOption?: (typeof ALLOWED_SEMINAR_LUNCH_OPTIONS)[number];

  @IsOptional()
  @IsUUID('4')
  excludeBookingId?: string;
}

export class CreateSeminarBookingDto {
  @IsOptional()
  @IsUUID('4', { message: 'Identifiant client invalide.' })
  guestId?: string;

  @ValidateIf((o) => !o.guestId)
  @IsString()
  @MinLength(2, { message: 'Le nom du client ou de l’entreprise est obligatoire.' })
  @MaxLength(160)
  clientName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  clientPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  billingNinea?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Date de début invalide (AAAA-MM-JJ).' })
  startDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Date de fin invalide (AAAA-MM-JJ).' })
  endDate!: string;

  @Type(() => Number)
  @IsInt({ message: 'Le nombre de participants doit être un entier.' })
  @Min(1)
  @Max(500)
  participantsCount!: number;

  @IsBoolean()
  coffeeBreak!: boolean;

  @IsString()
  @IsIn(ALLOWED_SEMINAR_LUNCH_OPTIONS, { message: 'Option de pause déjeuner invalide.' })
  lunchOption!: (typeof ALLOWED_SEMINAR_LUNCH_OPTIONS)[number];

  @IsOptional()
  @IsString()
  @IsIn(ALLOWED_SEMINAR_INITIAL_STATUSES, { message: 'État initial invalide (PROVISIONAL ou CONFIRMED).' })
  status?: (typeof ALLOWED_SEMINAR_INITIAL_STATUSES)[number];

  /** Surcharge manuelle du montant total : strictement réservée à la DIRECTION avec motif obligatoire */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Le prix négocié doit être un entier en FCFA.' })
  @Min(1)
  @Max(100_000_000)
  overrideTotalFcfa?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  priceOverrideReason?: string;
}

export class UpdateSeminarBookingDto {
  @IsOptional()
  @IsUUID('4')
  guestId?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  clientName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  clientPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  billingNinea?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  participantsCount?: number;

  @IsOptional()
  @IsBoolean()
  coffeeBreak?: boolean;

  @IsOptional()
  @IsString()
  @IsIn(ALLOWED_SEMINAR_LUNCH_OPTIONS)
  lunchOption?: (typeof ALLOWED_SEMINAR_LUNCH_OPTIONS)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  overrideTotalFcfa?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  priceOverrideReason?: string;
}

export class CancelSeminarBookingDto {
  @IsString()
  @MinLength(3, { message: 'Le motif d’annulation est obligatoire (3 caractères minimum).' })
  @MaxLength(500)
  reason!: string;
}
