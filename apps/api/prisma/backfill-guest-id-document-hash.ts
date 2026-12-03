/**
 * BUG-030 : rattrapage (backfill) de l'empreinte HMAC `id_document_hash`
 * pour les clients déjà en base. Ne touche QUE la nouvelle colonne, sans jamais
 * exposer les numéros en clair. Utilise ENCRYPTION_MASTER_KEY (jamais affichée).
 *
 * Usage : npx ts-node apps/api/prisma/backfill-guest-id-document-hash.ts
 */
import { PrismaClient } from '@prisma/client';
import { CryptoService } from '../src/common/security/crypto.service';

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  const cryptoService = new CryptoService();
  try {
    const guests = await prisma.guest.findMany({
      where: { idDocumentEncrypted: { not: null }, idDocumentHash: null },
      select: { id: true, idDocumentEncrypted: true },
    });
    let updated = 0;
    for (const g of guests) {
      try {
        const plain = cryptoService.decrypt(g.idDocumentEncrypted || '');
        if (!plain) continue;
        await prisma.guest.update({
          where: { id: g.id },
          data: { idDocumentHash: cryptoService.hashDocumentNumber(plain) },
        });
        updated += 1;
      } catch {
        // Pièce illisible/corrompue : on laisse id_document_hash à NULL, sans exposer le contenu.
      }
    }
    console.log(`Backfill id_document_hash : ${updated}/${guests.length} clients mis à jour.`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
