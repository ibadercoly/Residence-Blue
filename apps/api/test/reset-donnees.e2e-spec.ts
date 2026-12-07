import * as crypto from 'crypto';
import { PrismaClient } from '@prisma/client';
import { runResetDonnees } from '../../../scripts/reset-donnees';

describe('Script scripts/reset-donnees.ts (base de test residence_blue_e2e)', () => {
  const ownerPassword =
    process.env.TEST_APP_OWNER_PASSWORD || process.env.APP_OWNER_PASSWORD || '';

  function buildOwnerUrl(): string {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl || new URL(dbUrl).pathname !== '/residence_blue_e2e') {
      throw new Error('Ce test exige exclusivement la base residence_blue_e2e.');
    }
    const parsed = new URL(dbUrl);
    if (ownerPassword && parsed.username === 'app_user') {
      parsed.username = 'app_owner';
      parsed.password = ownerPassword;
    }
    return parsed.toString();
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: buildOwnerUrl() } },
  });

  const suffix = crypto.randomUUID().slice(0, 8);
  let primaryAdminId = '';
  let initialRoomsCount = 0;
  let initialRoomTypesCount = 0;
  let initialHotelSettingsCount = 0;
  let initialCategoriesCount = 0;
  let initialProductsCount = 0;
  let insertedGuestId = '';
  let insertedStaffUserId = '';

  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl || new URL(dbUrl).pathname !== '/residence_blue_e2e') {
      throw new Error('Ce test exige exclusivement la base residence_blue_e2e.');
    }

    // S'assurer que les données conservées de référence existent sur residence_blue_e2e
    let admin = await prisma.user.findFirst({ where: { isPrimaryAdmin: true } });
    if (!admin) {
      admin = await prisma.user.create({
        data: {
          id: crypto.randomUUID(),
          email: `admin.reset.e2e.${suffix}@residenceblue.sn`,
          fullName: 'Directeur Principal E2E',
          role: 'DIRECTION',
          isPrimaryAdmin: true,
          passwordHash: 'e2e-placeholder-hash',
          isActive: true,
        },
      });
    }
    primaryAdminId = admin.id;

    let roomType = await prisma.roomType.findFirst();
    if (!roomType) {
      roomType = await prisma.roomType.create({
        data: {
          id: crypto.randomUUID(),
          name: `Standard-Reset-${suffix}`,
          pricePerNight: 35000,
        },
      });
    }

    let room = await prisma.room.findFirst();
    if (!room) {
      room = await prisma.room.create({
        data: {
          id: crypto.randomUUID(),
          number: `R${suffix.slice(0, 4).toUpperCase()}`,
          typeId: roomType.id,
          floor: 1,
          category: 'Standard',
          pricePerNight: 35000,
          isActive: true,
        },
      });
    }

    const existingSettings = await prisma.hotelSetting.findFirst();
    if (!existingSettings) {
      await prisma.hotelSetting.create({
        data: { id: 'default' },
      });
    }

    let category = await prisma.restaurantCategory.findFirst();
    if (!category) {
      category = await prisma.restaurantCategory.create({
        data: {
          id: crypto.randomUUID(),
          name: `Plats-Reset-${suffix}`,
        },
      });
    }

    let product = await prisma.restaurantProduct.findFirst();
    if (!product) {
      product = await prisma.restaurantProduct.create({
        data: {
          id: crypto.randomUUID(),
          name: `Thiéboudienne-Reset-${suffix}`,
          categoryId: category.id,
          priceFcfa: 6500,
        },
      });
    }

    initialRoomsCount = await prisma.room.count();
    initialRoomTypesCount = await prisma.roomType.count();
    initialHotelSettingsCount = await prisma.hotelSetting.count();
    initialCategoriesCount = await prisma.restaurantCategory.count();
    initialProductsCount = await prisma.restaurantProduct.count();

    // Insérer des données de test opérationnelles dans chaque catégorie à nettoyer
    const staffUser = await prisma.user.create({
      data: {
        id: crypto.randomUUID(),
        email: `employe.reset.${suffix}@residenceblue.sn`,
        fullName: 'Employé Test Reset',
        role: 'RECEPTION',
        isPrimaryAdmin: false,
        passwordHash: 'e2e-placeholder-hash',
        isActive: true,
      },
    });
    insertedStaffUserId = staffUser.id;

    await prisma.refreshToken.create({
      data: {
        id: crypto.randomUUID(),
        userId: staffUser.id,
        tokenHash: `hash-${suffix}`,
        familyId: crypto.randomUUID(),
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    await prisma.workShift.create({
      data: {
        id: crypto.randomUUID(),
        employeeId: staffUser.id,
        date: new Date('2026-12-07T00:00:00.000Z'),
        heureDebut: '08:00',
        heureFin: '16:00',
        statut: 'PLANIFIE',
      },
    });

    await prisma.auditLog.create({
      data: {
        id: crypto.randomUUID(),
        userId: staffUser.id,
        action: 'TEST_RESET_EVENT',
        entity: 'User',
        entityId: staffUser.id,
      },
    });

    const guest = await prisma.guest.create({
      data: {
        id: crypto.randomUUID(),
        firstName: 'Moussa',
        lastName: `Diop-${suffix}`,
        fullName: `Moussa Diop-${suffix}`,
        phone: `+22177${Math.floor(1000000 + Math.random() * 8999999)}`,
      },
    });
    insertedGuestId = guest.id;

    const maxRes = await prisma.reservation.aggregate({ _max: { checkOutDate: true } });
    const baseMs = Math.max(
      Date.UTC(2028, 4, 10),
      maxRes._max.checkOutDate ? maxRes._max.checkOutDate.getTime() + 30 * 86400_000 : 0,
    );
    const checkInDate = new Date(baseMs);
    const checkOutDate = new Date(baseMs + 2 * 86400_000);

    const reservation = await prisma.reservation.create({
      data: {
        id: crypto.randomUUID(),
        reference: `RST-${suffix}`,
        guestId: guest.id,
        roomId: room.id,
        checkInDate,
        checkOutDate,
        nights: 2,
        totalFcfa: 70000,
        createdById: staffUser.id,
      },
    });

    const invoice = await prisma.invoice.create({
      data: {
        id: crypto.randomUUID(),
        invoiceNumber: `FAC-RST-${suffix}`,
        reservationId: reservation.id,
        guestId: guest.id,
        roomId: room.id,
        totalFcfa: 70000,
        balanceFcfa: 0,
        paidAmountFcfa: 70000,
        status: 'PAID',
      },
    });

    await prisma.invoiceLine.create({
      data: {
        id: crypto.randomUUID(),
        invoiceId: invoice.id,
        description: 'Séjour test',
        quantity: 2,
        unitPriceFcfa: 35000,
        totalPriceFcfa: 70000,
      },
    });

    await prisma.payment.create({
      data: {
        id: crypto.randomUUID(),
        invoiceId: invoice.id,
        method: 'CASH',
        amountFcfa: 70000,
        receivedById: staffUser.id,
      },
    });

    const order = await prisma.restaurantOrder.create({
      data: {
        id: crypto.randomUUID(),
        ticketNumber: `CMD-RST-${suffix}`,
        roomId: room.id,
        reservationId: reservation.id,
        totalTtcFcfa: 6500,
      },
    });

    await prisma.restaurantOrderLine.create({
      data: {
        id: crypto.randomUUID(),
        orderId: order.id,
        productId: product.id,
        name: product.name,
        quantity: 1,
        unitPriceFcfa: 6500,
        totalPriceFcfa: 6500,
      },
    });

    await prisma.restaurantOrderEvent.create({
      data: {
        id: crypto.randomUUID(),
        orderId: order.id,
        type: 'ENVOYEE',
        detail: 'Commande de test',
      },
    });

    await prisma.roomInterventionRequest.create({
      data: {
        id: crypto.randomUUID(),
        roomId: room.id,
        reportedById: staffUser.id,
        issueDescription: 'Fuite test',
      },
    });
  }, 30_000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('en mode dry-run (sans --confirm) affiche les compteurs sans rien supprimer', async () => {
    const report = await runResetDonnees({ confirm: false, silent: true });

    expect(report.mode).toBe('dry-run');
    expect(report.before.guests).toBeGreaterThanOrEqual(1);
    expect(report.before.nonPrimaryUsers).toBeGreaterThanOrEqual(1);

    const guestStillThere = await prisma.guest.findUnique({ where: { id: insertedGuestId } });
    const staffStillThere = await prisma.user.findUnique({ where: { id: insertedStaffUserId } });
    expect(guestStillThere).not.toBeNull();
    expect(staffStillThere).not.toBeNull();
  });

  it('avec --confirm supprime les données de test (client, réservations, factures, employés, audit) mais garde admin principal, chambres, paramètres et carte restaurant', async () => {
    const report = await runResetDonnees({ confirm: true, silent: true });

    expect(report.mode).toBe('confirm');
    expect(report.auditLogTruncated).toBe(true);

    // 1. L'administrateur principal est toujours là
    const admin = await prisma.user.findUnique({ where: { id: primaryAdminId } });
    expect(admin).not.toBeNull();
    expect(admin?.isPrimaryAdmin).toBe(true);
    expect(await prisma.user.count({ where: { isPrimaryAdmin: true } })).toBeGreaterThanOrEqual(1);

    // 2. Les chambres, types de chambres, paramètres et carte du restaurant sont toujours là
    expect(await prisma.room.count()).toBe(initialRoomsCount);
    expect(await prisma.roomType.count()).toBe(initialRoomTypesCount);
    expect(await prisma.hotelSetting.count()).toBe(initialHotelSettingsCount);
    expect(await prisma.restaurantCategory.count()).toBe(initialCategoriesCount);
    expect(await prisma.restaurantProduct.count()).toBe(initialProductsCount);

    // 3. Le client de test inséré et toutes les données opérationnelles sont supprimés
    expect(await prisma.guest.findUnique({ where: { id: insertedGuestId } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { id: insertedStaffUserId } })).toBeNull();
    expect(await prisma.guest.count()).toBe(0);
    expect(await prisma.reservation.count()).toBe(0);
    expect(await prisma.invoice.count()).toBe(0);
    expect(await prisma.invoiceLine.count()).toBe(0);
    expect(await prisma.payment.count()).toBe(0);
    expect(await prisma.restaurantOrder.count()).toBe(0);
    expect(await prisma.restaurantOrderLine.count()).toBe(0);
    expect(await prisma.restaurantOrderEvent.count()).toBe(0);
    expect(await prisma.roomInterventionRequest.count()).toBe(0);
    expect(await prisma.workShift.count()).toBe(0);
    expect(await prisma.refreshToken.count()).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);
    expect(await prisma.user.count({ where: { isPrimaryAdmin: false } })).toBe(0);
  });
});
