import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { BadRequestException } from '@nestjs/common';

export const MAX_CHAT_AUDIO_SIZE_BYTES = 5 * 1024 * 1024; // 5 Mo strict

export interface UploadedChatAudioFile {
  fieldname?: string;
  originalname?: string;
  encoding?: string;
  mimetype?: string;
  size?: number;
  buffer: Buffer;
}

/**
 * Retourne le répertoire de stockage des messages vocaux (`media_uploads/chat/` en production).
 */
export function getChatUploadsDir(): string {
  const custom = process.env.CHAT_MEDIA_DIR?.trim();
  const baseMediaDir = path.resolve(process.env.MEDIA_DIR || 'uploads/rooms');
  const dir = custom ? path.resolve(custom) : path.join(baseMediaDir, 'chat');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * Normalise le type MIME et vérifie qu'il s'agit strictement d'audio/webm ou audio/mp4.
 */
export function normalizeAllowedAudioMime(rawMime?: string): {
  mime: 'audio/webm' | 'audio/mp4';
  extension: '.webm' | '.m4a';
} {
  const baseMime = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (baseMime === 'audio/webm') {
    return { mime: 'audio/webm', extension: '.webm' };
  }
  if (baseMime === 'audio/mp4') {
    return { mime: 'audio/mp4', extension: '.m4a' };
  }
  throw new BadRequestException(
    'Format audio non autorisé. Seuls audio/webm et audio/mp4 (max 5 Mo) sont acceptés.',
  );
}

/**
 * Vérifie que le binaire respecte la taille maximale (5 Mo) et ne contient pas de signature active dangereuse.
 */
export function validateChatAudioBuffer(rawMime: string | undefined, buffer: Buffer): {
  mime: 'audio/webm' | 'audio/mp4';
  extension: '.webm' | '.m4a';
} {
  const resolved = normalizeAllowedAudioMime(rawMime);

  if (!buffer || buffer.length === 0) {
    throw new BadRequestException('Aucun contenu audio reçu.');
  }
  if (buffer.length > MAX_CHAT_AUDIO_SIZE_BYTES) {
    throw new BadRequestException('Le message vocal dépasse la taille maximale de 5 Mo.');
  }

  const headText = buffer.subarray(0, Math.min(buffer.length, 256)).toString('utf8').toLowerCase();
  const isBlockedSignature =
    headText.includes('<script') ||
    headText.includes('<!doctype') ||
    headText.includes('<html') ||
    headText.startsWith('%pdf-') ||
    (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) || // MZ executable
    (buffer.length >= 4 &&
      buffer[0] === 0x7f &&
      buffer[1] === 0x45 &&
      buffer[2] === 0x4c &&
      buffer[3] === 0x46); // ELF executable

  if (isBlockedSignature) {
    throw new BadRequestException('Contenu de fichier audio invalide ou dangereux.');
  }

  return resolved;
}

export function saveChatAudioFile(rawMime: string | undefined, buffer: Buffer): {
  filename: string;
  contentType: 'audio/webm' | 'audio/mp4';
  audioUrl: string;
  filePath: string;
} {
  const { mime, extension } = validateChatAudioBuffer(rawMime, buffer);
  const dir = getChatUploadsDir();
  const filename = `${randomUUID()}${extension}`;
  const filePath = path.join(dir, filename);

  fs.writeFileSync(filePath, buffer);

  return {
    filename,
    contentType: mime,
    audioUrl: `/api/chat/audio/${filename}`,
    filePath,
  };
}

export function resolveChatAudioFile(filename: string): {
  filePath: string;
  contentType: 'audio/webm' | 'audio/mp4';
} | null {
  if (!/^[0-9a-fA-F-]{36}\.(webm|m4a)$/.test(filename)) {
    return null;
  }
  const dir = getChatUploadsDir();
  const filePath = path.join(dir, filename);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const contentType = filename.toLowerCase().endsWith('.m4a') ? 'audio/mp4' : 'audio/webm';
  return { filePath, contentType };
}

export function deleteChatAudioFile(audioUrl?: string | null): void {
  if (!audioUrl) return;
  const filename = path.basename(audioUrl.split('?')[0]);
  const resolved = resolveChatAudioFile(filename);
  if (!resolved) return;
  try {
    fs.unlinkSync(resolved.filePath);
  } catch {
    // Ignorer si déjà supprimé
  }
}
