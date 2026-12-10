import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateChatMessageDto {
  @IsString()
  @IsNotEmpty({ message: 'Le message ne peut pas être vide.' })
  @MaxLength(2000, { message: 'Le message ne peut pas dépasser 2000 caractères.' })
  content!: string;

  @IsOptional()
  @IsUUID('4', { message: 'Identifiant destinataire invalide.' })
  receiverId?: string;
}

export class UploadChatAudioDto {
  @IsOptional()
  @IsUUID('4', { message: 'Identifiant destinataire invalide.' })
  receiverId?: string;
}

export class ChatMessagesQueryDto {
  @IsOptional()
  @IsUUID('4', { message: 'Identifiant interlocuteur invalide.' })
  withUserId?: string;
}
