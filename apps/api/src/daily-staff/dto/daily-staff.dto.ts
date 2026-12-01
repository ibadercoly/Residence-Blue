import { IsOptional, IsUUID } from 'class-validator';

export class StaffTargetUserDto {
  @IsUUID('4', { message: "L'identifiant du compte est invalide." })
  userId!: string;
}

export class AssignHousekeepingRoomDto {
  /** null ou absent = retirer la personne responsable de la chambre. */
  @IsOptional()
  @IsUUID('4', { message: "L'identifiant du compte Ménage est invalide." })
  housekeeperId?: string | null;
}
