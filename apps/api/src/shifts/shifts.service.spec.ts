import { jest } from '@jest/globals';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role, ShiftReplacementStatus, WorkShiftStatus } from '@prisma/client';
import { ShiftsService } from './shifts.service';

describe('ShiftsService (unit)', () => {
  const notificationsMock = {
    createShiftNotification: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    listShiftNotificationsForUser: jest.fn().mockResolvedValue([]),
  } as any;

  let auditCalls: any[];
  let prismaMock: any;
  let service: ShiftsService;

  beforeEach(() => {
    jest.clearAllMocks();
    auditCalls = [];
    prismaMock = {
      user: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      shiftTemplate: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
      },
      workShift: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      shiftReplacementRequest: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      notificationMessage: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      auditLog: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          auditCalls.push(data);
          return data;
        }),
      },
      $transaction: jest.fn().mockImplementation(async (cb: any) => cb(prismaMock)),
    };

    service = new ShiftsService(prismaMock, notificationsMock);
  });

  const director = { id: 'dir-1', role: Role.DIRECTION, fullName: 'Directrice' };
  const cookA = { id: 'cook-a', role: Role.CUISINIER, fullName: 'Cuisinier A' };
  const cookB = { id: 'cook-b', role: Role.CUISINIER, fullName: 'Cuisinier B' };

  it('crée un shift valide et rejette un chevauchement (y compris passage minuit)', async () => {
    prismaMock.user.findFirst.mockResolvedValue(cookA);
    prismaMock.workShift.findMany.mockResolvedValueOnce([]);
    prismaMock.workShift.create.mockResolvedValueOnce({
      id: 'shift-night',
      employeeId: cookA.id,
      date: new Date('2026-12-05T00:00:00.000Z'),
      templateId: null,
      heureDebut: '23:00',
      heureFin: '07:00',
      statut: WorkShiftStatus.PLANIFIE,
      notes: null,
      createdAt: new Date(),
      employee: cookA,
      template: null,
    });

    const created = await service.createShift(director, {
      employeeId: cookA.id,
      date: '2026-12-05',
      heureDebut: '23:00',
      heureFin: '07:00',
    });
    expect(created.heureDebut).toBe('23:00');
    expect(created.heureFin).toBe('07:00');
    expect(auditCalls[0]?.action).toBe('SHIFT_CREATE');

    // Chevauchement le lendemain matin (06:00-10:00 le 2026-12-06 chevauche 23:00-07:00 du 2026-12-05)
    prismaMock.workShift.findMany.mockResolvedValueOnce([
      {
        id: 'shift-night',
        employeeId: cookA.id,
        date: new Date('2026-12-05T00:00:00.000Z'),
        heureDebut: '23:00',
        heureFin: '07:00',
        statut: WorkShiftStatus.PLANIFIE,
      },
    ]);

    await expect(
      service.createShift(director, {
        employeeId: cookA.id,
        date: '2026-12-06',
        heureDebut: '06:00',
        heureFin: '10:00',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('refuse à un employé de créer ou modifier un shift (403)', async () => {
    await expect(
      service.createShift(cookA, {
        employeeId: cookA.id,
        date: '2026-12-10',
        heureDebut: '08:00',
        heureFin: '16:00',
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.updateShift(cookA, 'shift-1', { heureDebut: '09:00' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('envoie le rappel à 20h00 (heure de Dakar) sans doublon', async () => {
    // 19h55 Dakar -> aucun rappel
    const before20h = new Date('2026-12-01T19:55:00.000Z');
    expect(await service.checkAndSendTomorrowReminders(before20h)).toBe(0);

    // 20h05 Dakar -> envoie pour le 2026-12-02
    const after20h = new Date('2026-12-01T20:05:00.000Z');
    prismaMock.workShift.findMany.mockResolvedValueOnce([
      {
        id: 'shift-tmr',
        employeeId: cookB.id,
        date: new Date('2026-12-02T00:00:00.000Z'),
        heureDebut: '08:00',
        heureFin: '16:00',
        statut: WorkShiftStatus.PLANIFIE,
        employee: cookB,
      },
    ]);
    prismaMock.notificationMessage.findMany.mockResolvedValueOnce([]);

    const sent = await service.checkAndSendTomorrowReminders(after20h);
    expect(sent).toBe(1);
    expect(notificationsMock.createShiftNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SHIFT_REMINDER',
        title: 'Vous avez un shift demain à 08:00',
        targetUserIds: [cookB.id],
      }),
    );
  });

  it('trace l acceptation du collègue puis l approbation Direction', async () => {
    const reqObj = {
      id: 'req-1',
      shiftId: 'shift-1',
      demandeurId: cookA.id,
      remplacantId: cookB.id,
      motif: 'Rendez-vous médical',
      statut: ShiftReplacementStatus.EN_ATTENTE_COLLEGUE,
      refusMotif: null,
      createdAt: new Date(),
      decidedAt: null,
      demandeur: cookA,
      remplacant: cookB,
      shift: {
        id: 'shift-1',
        employeeId: cookA.id,
        date: new Date('2026-12-12T00:00:00.000Z'),
        templateId: null,
        heureDebut: '08:00',
        heureFin: '16:00',
        statut: WorkShiftStatus.PLANIFIE,
        notes: null,
        employee: cookA,
      },
    };

    prismaMock.shiftReplacementRequest.findUnique.mockResolvedValueOnce(reqObj);
    prismaMock.shiftReplacementRequest.update.mockResolvedValueOnce({
      ...reqObj,
      statut: ShiftReplacementStatus.EN_ATTENTE_DIRECTION,
    });

    const accepted = await service.acceptReplacement(cookB, 'req-1');
    expect(accepted.statut).toBe(ShiftReplacementStatus.EN_ATTENTE_DIRECTION);
    expect(notificationsMock.createShiftNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        targetRoles: ['DIRECTION'],
        targetUserIds: [cookA.id],
      }),
    );

    prismaMock.shiftReplacementRequest.findUnique.mockResolvedValueOnce({
      ...reqObj,
      statut: ShiftReplacementStatus.EN_ATTENTE_DIRECTION,
    });
    prismaMock.workShift.update.mockResolvedValueOnce({
      ...reqObj.shift,
      statut: WorkShiftStatus.REMPLACE,
      createdAt: new Date(),
    });
    prismaMock.workShift.create.mockResolvedValueOnce({
      ...reqObj.shift,
      id: 'shift-2',
      employeeId: cookB.id,
      employee: cookB,
      statut: WorkShiftStatus.PLANIFIE,
      createdAt: new Date(),
    });
    prismaMock.shiftReplacementRequest.update.mockResolvedValueOnce({
      ...reqObj,
      statut: ShiftReplacementStatus.APPROUVE,
      decidedAt: new Date(),
    });

    const approved = await service.approveReplacement(director, 'req-1');
    expect(approved.originalShift.statut).toBe(WorkShiftStatus.REMPLACE);
    expect(approved.assignedShift.employeeId).toBe(cookB.id);
    expect(approved.assignedShift.statut).toBe(WorkShiftStatus.PLANIFIE);
  });

  it('autorise RECEPTION à lister l équipe complète en lecture tout en bloquant toute écriture (403)', async () => {
    const reception = { id: 'rec-1', role: Role.RECEPTION, fullName: 'Assistant Réception' };
    prismaMock.user.findMany.mockResolvedValueOnce([cookA, cookB]);

    await service.listEmployees(reception, false);
    expect(prismaMock.user.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          role: { in: expect.arrayContaining([Role.CUISINIER, Role.HOUSEKEEPING, Role.RECEPTION]) },
          id: undefined,
        }),
      }),
    );

    await service.listEmployees(reception, true);
    expect(prismaMock.user.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          role: { in: [Role.RECEPTION] },
          id: { not: reception.id },
        }),
      }),
    );

    await expect(
      service.createShift(reception, {
        employeeId: cookA.id,
        date: '2026-12-10',
        heureDebut: '08:00',
        heureFin: '16:00',
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
