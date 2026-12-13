import { jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { RoomsService } from './rooms.service';
import { PrismaService } from '../prisma/prisma.service';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role, RoomStatus } from '@residence-blue/shared';

describe('RoomsService (Tests Unitaires Métier)', () => {
  let service: RoomsService;
  let mockPrisma: any;

  const sampleRoom = {
    id: 'a0000000-0000-0000-0000-000000000101',
    number: '101',
    typeId: 'b0000000-0000-0000-0000-000000000001',
    floor: 1,
    status: 'FREE',
    amenities: ['Climatisation', 'Wi-Fi Fibre'],
    type: {
      id: 'b0000000-0000-0000-0000-000000000001',
      name: 'Standard',
      pricePerNight: 35000,
    },
  };

  beforeEach(async () => {
    mockPrisma = {
      room: {
        findMany: jest.fn().mockResolvedValue([sampleRoom]),
        findUnique: jest.fn().mockImplementation(({ where }: { where: { id: string } }) => {
          if (where.id === sampleRoom.id) {
            return Promise.resolve(sampleRoom);
          }
          return Promise.resolve(null);
        }),
        update: jest.fn().mockImplementation(({ data }: { data: { status: string } }) =>
          Promise.resolve({ ...sampleRoom, status: data.status }),
        ),
      },
      roomType: {
        findUnique: jest.fn().mockResolvedValue(sampleRoom.type),
        create: jest.fn().mockResolvedValue(sampleRoom.type),
        update: jest.fn().mockResolvedValue(sampleRoom.type),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit-uuid-1' }),
      },
      roomInterventionRequest: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn().mockImplementation(async (callback) => callback(mockPrisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RoomsService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<RoomsService>(RoomsService);
  });

  describe('findAll & findOne', () => {
    it('doit lister toutes les chambres ordonnées', async () => {
      const rooms = await service.findAll();
      expect(rooms).toHaveLength(1);
      expect(rooms[0].number).toBe('101');
    });

    it('doit lever NotFoundException pour un UUID inexistant', async () => {
      await expect(
        service.findOne('00000000-0000-0000-0000-999999999999'),
      ).rejects.toThrow(NotFoundException);
    });

    it('doit lever NotFoundException pour un format non-UUID', async () => {
      await expect(service.findOne('invalid-uuid')).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateStatus & Machine à états', () => {
    it('doit autoriser le passage CLEANING -> FREE (propreté ménage) et créer un log d’audit', async () => {
      mockPrisma.room.findUnique.mockResolvedValueOnce({
        ...sampleRoom,
        status: RoomStatus.CLEANING,
      });
      mockPrisma.room.update.mockResolvedValueOnce({
        ...sampleRoom,
        status: RoomStatus.FREE,
      });
      const updated = await service.updateStatus(
        sampleRoom.id,
        { status: RoomStatus.FREE, reason: 'Ménage terminé' },
        Role.HOUSEKEEPING,
        'user-uuid-1',
        '127.0.0.1',
      );
      expect(updated.status).toBe(RoomStatus.FREE);
      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'ROOM_STATUS_CHANGE',
            entity: 'Room',
            entityId: sampleRoom.id,
            before: expect.objectContaining({ status: RoomStatus.CLEANING }),
            after: expect.objectContaining({ status: RoomStatus.FREE }),
          }),
        }),
      );
    });

    it('doit REFUSER (403) la validation de propreté CLEANING -> FREE pour RECEPTION (exclusivité de l’équipe Ménage)', async () => {
      mockPrisma.room.findUnique.mockResolvedValueOnce({
        ...sampleRoom,
        status: RoomStatus.CLEANING,
      });

      await expect(
        service.updateStatus(
          sampleRoom.id,
          { status: RoomStatus.FREE, reason: 'Validation par la réception' },
          Role.RECEPTION,
          'user-uuid-2',
          '127.0.0.1',
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('doit REFUSER (403) la validation de propreté à la Direction : seul le Ménage nettoie (CLEANING -> FREE)', async () => {
      mockPrisma.room.findUnique.mockResolvedValueOnce({
        ...sampleRoom,
        status: RoomStatus.CLEANING,
      });

      await expect(
        service.updateStatus(
          sampleRoom.id,
          { status: RoomStatus.FREE, reason: 'Contrôle direction' },
          Role.DIRECTION,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('doit autoriser la Direction à signaler une chambre à nettoyer (FREE -> CLEANING)', async () => {
      mockPrisma.room.findUnique.mockResolvedValueOnce({
        ...sampleRoom,
        status: RoomStatus.FREE,
      });
      mockPrisma.room.update.mockResolvedValueOnce({
        ...sampleRoom,
        status: RoomStatus.CLEANING,
      });

      const updated = await service.updateStatus(
        sampleRoom.id,
        { status: RoomStatus.CLEANING, reason: 'À nettoyer' },
        Role.DIRECTION,
      );

      expect(updated.status).toBe(RoomStatus.CLEANING);
    });

    it('doit REFUSER (403) le check-in direct (FREE -> OCCUPIED) hors Planning même pour DIRECTION', async () => {
      await expect(
        service.updateStatus(
          sampleRoom.id,
          { status: RoomStatus.OCCUPIED, reason: 'Check-in direct' },
          Role.DIRECTION,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('doit REJETER catégoriquement la transition OCCUPIED -> FREE même pour DIRECTION', async () => {
      mockPrisma.room.findUnique.mockResolvedValueOnce({
        ...sampleRoom,
        status: RoomStatus.OCCUPIED,
      });

      await expect(
        service.updateStatus(
          sampleRoom.id,
          { status: RoomStatus.FREE },
          Role.DIRECTION,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('doit REJETER la transition si le rôle n’est pas habilité (ex: RESTAURANT)', async () => {
      await expect(
        service.updateStatus(
          sampleRoom.id,
          { status: RoomStatus.OCCUPIED },
          Role.RESTAURANT,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('doit REFUSER (403) le passage en MAINTENANCE sans demande d’intervention APPROVED par la Direction', async () => {
      mockPrisma.roomInterventionRequest.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.updateStatus(
          sampleRoom.id,
          { status: RoomStatus.MAINTENANCE, reason: 'Sans validation' },
          Role.MAINTENANCE,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('doit AUTORISER le passage en MAINTENANCE si une demande d’intervention APPROVED existe', async () => {
      mockPrisma.roomInterventionRequest.findFirst.mockResolvedValueOnce({
        id: 'approved-int-1',
      });

      const updated = await service.updateStatus(
        sampleRoom.id,
        { status: RoomStatus.MAINTENANCE, reason: 'Intervention validée' },
        Role.MAINTENANCE,
      );
      expect(updated.status).toBe(RoomStatus.MAINTENANCE);
    });
  });

  describe('Gestion des tarifs (RoomType)', () => {
    it('doit créer une catégorie et enregistrer une trace d’audit', async () => {
      const type = await service.createRoomType(
        { name: 'Standard', pricePerNight: 35000 },
        'admin-uuid',
        '127.0.0.1',
      );

      expect(type.name).toBe('Standard');
      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'ROOM_TYPE_CREATE' }),
        }),
      );
    });
  });

  describe('Ménage en séjour / Client sorti (Choix 1 strict)', () => {
    it('autorise Réception/Direction à demander le ménage sur chambre OCCUPIED et bloque le rôle HOUSEKEEPING sur requestStayCleaning', async () => {
      const occupiedRoom = {
        ...sampleRoom,
        status: 'OCCUPIED',
        stayCleaningRequested: false,
        stayCleaningRequestedAt: null,
        stayCleaningCompletedAt: null,
      };
      mockPrisma.room.findUnique.mockResolvedValueOnce(occupiedRoom);
      mockPrisma.room.update.mockResolvedValueOnce({
        ...occupiedRoom,
        stayCleaningRequested: true,
        stayCleaningRequestedAt: new Date(),
        assignedHousekeeper: null,
      });

      await expect(
        service.requestStayCleaning(sampleRoom.id, Role.HOUSEKEEPING, 'hk-1'),
      ).rejects.toThrow(ForbiddenException);

      const res = await service.requestStayCleaning(sampleRoom.id, Role.RECEPTION, 'rec-1');
      expect(res.stayCleaningRequested).toBe(true);
      expect(res.status).toBe('OCCUPIED');
    });

    it('refuse completeStayCleaning si stayCleaningRequested=false (Choix 1) et valide en conservant OCCUPIED si demandé', async () => {
      mockPrisma.room.findUnique.mockResolvedValueOnce({
        ...sampleRoom,
        status: 'OCCUPIED',
        stayCleaningRequested: false,
      });
      await expect(
        service.completeStayCleaning(sampleRoom.id, Role.HOUSEKEEPING, 'hk-1'),
      ).rejects.toThrow(BadRequestException);

      mockPrisma.room.findUnique.mockResolvedValueOnce({
        ...sampleRoom,
        status: 'OCCUPIED',
        stayCleaningRequested: true,
      });
      mockPrisma.room.update.mockResolvedValueOnce({
        ...sampleRoom,
        status: 'OCCUPIED',
        stayCleaningRequested: false,
        stayCleaningRequestedAt: null,
        stayCleaningCompletedAt: new Date(),
        assignedHousekeeper: null,
      });

      const done = await service.completeStayCleaning(sampleRoom.id, Role.HOUSEKEEPING, 'hk-1');
      expect(done.status).toBe('OCCUPIED');
      expect(done.stayCleaningRequested).toBe(false);
      expect(done.stayCleaningCompletedAt).toBeTruthy();
    });

    it('refuse completeStayCleaning à la Direction et à la Réception : seule l’équipe Ménage nettoie', async () => {
      await expect(
        service.completeStayCleaning(sampleRoom.id, Role.DIRECTION, 'dir-1'),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.completeStayCleaning(sampleRoom.id, Role.RECEPTION, 'rec-1'),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
