import { IsOptional, IsUUID } from 'class-validator';

export class ApproveRoomInterventionDto {
  /** Technicien concerné par la panne (ciblage par personne). */
  @IsOptional()
  @IsUUID('4', { message: "L'identifiant du technicien est invalide." })
  targetUserId?: string;
}
