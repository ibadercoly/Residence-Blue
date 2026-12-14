import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Période d'export des heures du personnel.
 * Les deux bornes sont obligatoires pour éviter tout export « par défaut » non maîtrisé.
 */
export class StaffHoursExportQueryDto {
  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, {
    message: 'La date de début doit être au format YYYY-MM-DD.',
  })
  from!: string;

  @Transform(trimString)
  @Matches(DATE_KEY_PATTERN, {
    message: 'La date de fin doit être au format YYYY-MM-DD.',
  })
  to!: string;
}
