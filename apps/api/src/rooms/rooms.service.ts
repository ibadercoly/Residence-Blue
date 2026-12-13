import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { appendChainedAuditLog } from '../common/audit/audit.service';
import {
  isHousekeepingAccount,
  isRoomStatusTransitionAllowed,
  normalizeTariffCategoryCode,
  RoomStatus as SharedRoomStatus,
  RoomStatusStreamEvent,
  UNCLASSIFIED_ROOM_CATEGORY,
} from '@residence-blue/shared';
import { Observable, Subject, Subscription, concat, from } from 'rxjs';
import { ReservationStatus, RoomStatus } from '@prisma/client';
import { UpdateRoomStatusDto } from './dto/update-room-status.dto';
import { AvailableRoomsQueryDto } from './dto/available-rooms-query.dto';
import { CreateRoomDto } from './dto/create-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { CreateRoomTypeDto, UpdateRoomTypeDto } from './dto/create-room-type.dto';
import { saveRoomImageFile, deleteRoomImageFile, UploadedImageFile } from './rooms-image.util';
import { RoomEventsService } from './room-events.service';
import { StaffEventsService } from '../daily-staff/staff-events.service';
import { NotificationsService } from '../notifications/notifications.service';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class RoomsService implements OnModuleInit, OnModuleDestroy {
  private readonly roomEvents$ = new Subject<RoomStatusStreamEvent>();
  private readonly recentRoomEventsBuffer: RoomStatusStreamEvent[] = [];
  private nextEventId = 1;
  private readonly subscriptions: Subscription[] = [];

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly roomEventsBus?: RoomEventsService,
    @Optional() private readonly staffEvents?: StaffEventsService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  onModuleInit(): void {
    // BUG-022 : relayer vers le flux SSE /api/rooms/stream tout changement d'état émis par d'autres modules
    if (this.roomEventsBus) {
      this.subscriptions.push(
        this.roomEventsBus.statusChanged$.subscribe((evt) => {
          this.emitRoomStatusEvent(evt);
        }),
      );
    }
    if (this.staffEvents) {
      this.subscriptions.push(
        this.staffEvents.roomsReleased$.subscribe((roomIds) => {
          void this.broadcastReleasedRooms(roomIds);
        }),
      );
    }
  }

  onModuleDestroy(): void {
    for (const s of this.subscriptions) {
      s.unsubscribe();
    }
    this.subscriptions.length = 0;
  }

  private async broadcastReleasedRooms(roomIds: string[]): Promise<void> {
    if (!roomIds.length || !this.prisma?.room?.findMany) return;
    try {
      const rooms = await this.prisma.room.findMany({
        where: { id: { in: roomIds } },
        select: { id: true, number: true, status: true },
      });
      for (const r of rooms) {
        this.emitRoomStatusEvent({
          roomId: r.id,
          roomNumber: r.number,
          status: r.status as unknown as SharedRoomStatus,
          previousStatus: r.status as unknown as SharedRoomStatus,
          reason: 'Chambre libérée suite à absence/désactivation',
        });
      }
    } catch {
      // Ne jamais faire planter le bus SSE sur une erreur transitoire
    }
  }

  /**
   * Retourne le flux SSE des changements de statut de chambre avec reprise par Last-Event-ID.
   * Aucun montant ni nom de client n'y est jamais inclus.
   */
  getRoomEventStream(lastEventId?: number): Observable<RoomStatusStreamEvent> {
    const replayEvents =
      typeof lastEventId === 'number' && !Number.isNaN(lastEventId)
        ? this.recentRoomEventsBuffer.filter((evt) => evt.eventId > lastEventId)
        : [];
    const live$ = this.roomEvents$.asObservable();
    return replayEvents.length > 0 ? concat(from(replayEvents), live$) : live$;
  }

  private emitRoomStatusEvent(params: {
    roomId: string;
    roomNumber: string;
    status: SharedRoomStatus;
    previousStatus: SharedRoomStatus;
    reason?: string | null;
    stayCleaningRequested?: boolean;
    stayCleaningRequestedAt?: string | null;
    stayCleaningCompletedAt?: string | null;
  }): void {
    const evt: RoomStatusStreamEvent = {
      eventId: this.nextEventId++,
      type: 'ROOM_STATUS_UPDATED',
      roomId: params.roomId,
      roomNumber: params.roomNumber,
      status: params.status,
      previousStatus: params.previousStatus,
      reason: params.reason ?? null,
      ...(params.stayCleaningRequested !== undefined
        ? { stayCleaningRequested: params.stayCleaningRequested }
        : {}),
      ...(params.stayCleaningRequestedAt !== undefined
        ? { stayCleaningRequestedAt: params.stayCleaningRequestedAt }
        : {}),
      ...(params.stayCleaningCompletedAt !== undefined
        ? { stayCleaningCompletedAt: params.stayCleaningCompletedAt }
        : {}),
      timestamp: new Date().toISOString(),
    };
    this.recentRoomEventsBuffer.push(evt);
    if (this.recentRoomEventsBuffer.length > 100) {
      this.recentRoomEventsBuffer.shift();
    }
    this.roomEvents$.next(evt);
  }

  /**
   * Retourne la liste complète des chambres avec leur catégorie et tarif,
   * triées par étage puis par numéro de chambre.
   */
  async findAll(
    userOrRole?: string | { id?: string; role?: string; starterProfile?: string },
  ) {
    const userObj = typeof userOrRole === 'object' && userOrRole !== null ? userOrRole : null;
    const roleStr = userObj ? String(userObj.role || '') : String(userOrRole || '');
    const userId = userObj?.id;
    const isMaintenance = roleStr.toUpperCase() === 'MAINTENANCE';
    const isHousekeeping = userObj
      ? isHousekeepingAccount(userObj)
      : roleStr.toUpperCase() === 'HOUSEKEEPING';
    const visibleStatuses = isMaintenance
      ? ['APPROVED']
      : ['PENDING_DIRECTOR', 'APPROVED'];

    const rooms = await this.prisma.room.findMany({
      include: {
        type: true,
        assignedHousekeeper: { select: { id: true, fullName: true } },
        tariffCategory: {
          include: {
            tariffs: {
              where: { isActive: true },
              orderBy: { displayOrder: 'asc' },
            },
          },
        },
        interventionRequests: {
          where: { status: { in: visibleStatuses as any } },
          orderBy: { createdAt: 'desc' },
          include: {
            reportedBy: { select: { id: true, fullName: true, email: true, role: true } },
            approvedBy: { select: { id: true, fullName: true, email: true, role: true } },
            targetUser: { select: { id: true, fullName: true, email: true, role: true } },
          },
        },
      },
      orderBy: [{ floor: 'asc' }, { number: 'asc' }],
    });

    const visibleRooms = rooms.filter((room: any) => {
      if (
        isHousekeeping &&
        userId &&
        (String(room.status) === 'CLEANING' ||
          (String(room.status) === 'OCCUPIED' && Boolean(room.stayCleaningRequested))) &&
        room.assignedHousekeeperId &&
        room.assignedHousekeeperId !== userId
      ) {
        return false;
      }
      return true;
    });

    return visibleRooms.map((room: any) => {
      const { interventionRequests, tariffCategory, assignedHousekeeper, ...roomData } = room;
      const filteredRequests = (interventionRequests || []).filter((req: any) => {
        if (!isMaintenance) return true;
        if (req.status !== 'APPROVED') return false;
        return !userId || !req.targetUserId || req.targetUserId === userId;
      });
      const definedTariffs = (tariffCategory?.tariffs || [])
        .map((t: any) => t.pricePerNightFcfa)
        .filter((p: any): p is number => typeof p === 'number' && p > 0);
      const minTariffFcfa =
        definedTariffs.length > 0 ? Math.min(...definedTariffs) : null;
      const isUnclassified = !tariffCategory;
      const effectiveCategory = tariffCategory?.name || room.category || UNCLASSIFIED_ROOM_CATEGORY;

      return {
        ...roomData,
        assignedHousekeeperName: assignedHousekeeper?.fullName ?? null,
        category: effectiveCategory,
        pricePerNight: minTariffFcfa ?? roomData.pricePerNight ?? null,
        tariffCategory: tariffCategory
          ? { id: tariffCategory.id, code: tariffCategory.code, name: tariffCategory.name }
          : null,
        isUnclassified,
        minTariffFcfa,
        activeInterventions: filteredRequests.map((req: any) => ({
          id: req.id,
          roomId: req.roomId,
          roomNumber: room.number,
          roomFloor: room.floor,
          roomCategory: effectiveCategory,
          reportedById: req.reportedById,
          reportedByName: req.reportedBy?.fullName || req.reportedBy?.email || 'Équipe',
          reportedByRole: req.reportedBy?.role,
          issueDescription: req.issueDescription,
          status: req.status,
          approvedById: req.approvedById ?? null,
          approvedByName: req.approvedBy?.fullName || req.approvedBy?.email || null,
          approvedAt: req.approvedAt instanceof Date ? req.approvedAt.toISOString() : req.approvedAt ?? null,
          rejectionReason: req.rejectionReason ?? null,
          targetUserId: req.targetUserId ?? null,
          targetUserName: req.targetUser?.fullName || req.targetUser?.email || null,
          createdAt: req.createdAt instanceof Date ? req.createdAt.toISOString() : req.createdAt,
          updatedAt: req.updatedAt instanceof Date ? req.updatedAt.toISOString() : req.updatedAt,
        })),
      };
    });
  }

  /**
   * Retourne uniquement les chambres libres sur la période [checkIn, checkOut[
   * (exclut chambres inactives, en MAINTENANCE et chambres réservées).
   */
  async findAvailable(query: AvailableRoomsQueryDto) {
    const checkInDate = new Date(`${query.checkIn}T00:00:00.000Z`);
    const checkOutDate = new Date(`${query.checkOut}T00:00:00.000Z`);
    if (
      isNaN(checkInDate.getTime()) ||
      isNaN(checkOutDate.getTime()) ||
      checkOutDate <= checkInDate
    ) {
      throw new BadRequestException(
        'La date de départ doit être strictement postérieure à la date d’arrivée.',
      );
    }

    const nights = Math.max(
      1,
      Math.round((checkOutDate.getTime() - checkInDate.getTime()) / 86400000),
    );
    const category = query.category?.trim();

    const [rooms, settings] = await Promise.all([
      this.prisma.room.findMany({
        where: {
          isActive: true,
          status: { not: RoomStatus.MAINTENANCE },
          ...(category
            ? { category: { equals: category, mode: 'insensitive' } }
            : {}),
          reservations: {
            none: {
              ...(query.excludeReservationId
                ? { id: { not: query.excludeReservationId } }
                : {}),
              status: {
                notIn: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW],
              },
              checkInDate: { lt: checkOutDate },
              checkOutDate: { gt: checkInDate },
            },
          },
        },
        select: {
          id: true,
          number: true,
          category: true,
          tariffCategoryId: true,
          tariffCategory: {
            select: {
              id: true,
              code: true,
              name: true,
              tariffs: {
                where: { isActive: true },
                select: {
                  guestsCount: true,
                  roomsUsed: true,
                  pricePerNightFcfa: true,
                },
              },
            },
          },
          floor: true,
          adultsCapacity: true,
          childrenCapacity: true,
          pricePerNight: true,
          breakfastIncluded: true,
        },
        orderBy: [{ floor: 'asc' }, { number: 'asc' }],
      }),
      this.prisma.hotelSetting.findUnique({
        where: { id: 'default' },
        select: {
          tourismTaxPerNightPerPerson: true,
          tourismTaxIncludesChildren: true,
          vatRatePercent: true,
        },
      }),
    ]);

    return {
      checkIn: query.checkIn,
      checkOut: query.checkOut,
      nights,
      total: rooms.length,
      rates: {
        tourismTaxPerNightPerPerson: settings?.tourismTaxPerNightPerPerson ?? 1000,
        tourismTaxIncludesChildren: settings?.tourismTaxIncludesChildren ?? false,
        vatRatePercent: settings?.vatRatePercent ?? 10,
      },
      items: rooms.map((r: any) => {
        const definedPrices = (r.tariffCategory?.tariffs || [])
          .map((t: any) => t.pricePerNightFcfa)
          .filter((p: any): p is number => typeof p === 'number' && p > 0);
        const minTariff = definedPrices.length > 0 ? Math.min(...definedPrices) : null;
        const effectiveCategory = r.tariffCategory?.name || r.category || UNCLASSIFIED_ROOM_CATEGORY;
        const isApartment = r.tariffCategory?.code === 'APPARTEMENT';
        const effectiveAdultsCap = isApartment ? Math.max(6, r.adultsCapacity) : r.adultsCapacity;
        return {
          id: r.id,
          number: r.number,
          category: effectiveCategory,
          tariffCategoryId: r.tariffCategoryId ?? null,
          tariffCategoryCode: r.tariffCategory?.code ?? null,
          isUnclassified: !r.tariffCategory,
          floor: r.floor,
          adultsCapacity: effectiveAdultsCap,
          childrenCapacity: r.childrenCapacity,
          capacity: effectiveAdultsCap + r.childrenCapacity,
          pricePerNight: minTariff,
          breakfastIncluded: r.breakfastIncluded,
        };
      }),
    };
  }

  /**
   * Recherche une chambre par son identifiant unique.
   */
  async findOne(
    id: string,
    user?: { id?: string; role?: string; starterProfile?: string },
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException(`Chambre avec l’identifiant "${id}" introuvable.`);
    }

    const room = await this.prisma.room.findUnique({
      where: { id },
      include: {
        type: true,
        assignedHousekeeper: { select: { id: true, fullName: true } },
        tariffCategory: {
          include: {
            tariffs: {
              where: { isActive: true },
              orderBy: { displayOrder: 'asc' },
            },
          },
        },
      },
    });

    if (!room) {
      throw new NotFoundException(`Chambre avec l’identifiant "${id}" introuvable.`);
    }

    if (user?.id) {
      const assignedHousekeeperId = (room as any).assignedHousekeeperId as string | null | undefined;
      if (
        isHousekeepingAccount(user) &&
        String(room.status) === 'CLEANING' &&
        assignedHousekeeperId &&
        assignedHousekeeperId !== user.id
      ) {
        throw new ForbiddenException(
          'Cette chambre est confiée à un autre membre du Ménage aujourd’hui.',
        );
      }

      if (
        String(user.role || '').toUpperCase() === 'MAINTENANCE' &&
        String(room.status) === 'MAINTENANCE' &&
        this.prisma.roomInterventionRequest?.findMany
      ) {
        const approved = await this.prisma.roomInterventionRequest.findMany({
          where: { roomId: id, status: 'APPROVED' },
          select: { targetUserId: true },
        });
        if (
          approved.length > 0 &&
          !approved.some((req) => !req.targetUserId || req.targetUserId === user.id)
        ) {
          throw new ForbiddenException(
            "Cette panne est confiée à un autre membre de l'équipe Technique.",
          );
        }
      }
    }

    const { assignedHousekeeper, ...rest } = room as any;
    return assignedHousekeeper?.fullName
      ? { ...rest, assignedHousekeeperName: assignedHousekeeper.fullName }
      : rest;
  }

  /**
   * BUG-021 : Vérifie l'historique RÉEL d'exploitation d'une chambre en base Prisma
   * (réservations, factures, commandes restaurant, demandes d'intervention technique).
   */
  async getRoomHistory(_roomNumber: string, roomId: string): Promise<{
    reservationsCount: number;
    invoicesCount: number;
    ordersCount: number;
    interventionsCount: number;
  }> {
    if (!roomId || !UUID_REGEX.test(roomId)) {
      return { reservationsCount: 0, invoicesCount: 0, ordersCount: 0, interventionsCount: 0 };
    }
    const [reservationsCount, invoicesCount, ordersCount, interventionsCount] = await Promise.all([
      this.prisma.reservation?.count ? this.prisma.reservation.count({ where: { roomId } }) : 0,
      this.prisma.invoice?.count ? this.prisma.invoice.count({ where: { roomId } }) : 0,
      this.prisma.restaurantOrder?.count
        ? this.prisma.restaurantOrder.count({ where: { roomId } })
        : 0,
      this.prisma.roomInterventionRequest?.count
        ? this.prisma.roomInterventionRequest.count({ where: { roomId } })
        : 0,
    ]);

    return {
      reservationsCount,
      invoicesCount,
      ordersCount,
      interventionsCount,
    };
  }

  /**
   * Création d'une nouvelle chambre (Réservé à DIRECTION).
   */
  async createRoom(
    dto: CreateRoomDto,
    file?: UploadedImageFile,
    userId?: string,
    ip?: string,
  ) {
    const cleanNumber = dto.number.trim();
    const existing = await this.prisma.room.findUnique({
      where: { number: cleanNumber },
    });

    if (existing) {
      throw new BadRequestException(`La chambre "${cleanNumber}" existe déjà.`);
    }

    let resolvedUserId: string | null = null;
    if (userId && UUID_REGEX.test(userId)) {
      const userExists = await this.prisma.user.findUnique({ where: { id: userId } });
      if (userExists) {
        resolvedUserId = userExists.id;
      }
    }

    // Trouver ou créer la catégorie (RoomType) et rattacher la catégorie tarifaire réelle (TariffCategory)
    let resolvedTariffCategory: { id: string; code: string; name: string } | null = null;
    if (dto.tariffCategoryId) {
      resolvedTariffCategory = await this.prisma.tariffCategory.findUnique({
        where: { id: dto.tariffCategoryId },
        select: { id: true, code: true, name: true },
      });
    } else if (dto.category) {
      const code = normalizeTariffCategoryCode(dto.category);
      if (code) {
        resolvedTariffCategory = await this.prisma.tariffCategory.findUnique({
          where: { code },
          select: { id: true, code: true, name: true },
        });
      }
    }

    const categoryName =
      resolvedTariffCategory?.name || dto.category?.trim() || UNCLASSIFIED_ROOM_CATEGORY;
    let roomType = await this.prisma.roomType.findUnique({
      where: { name: categoryName },
    });

    if (!roomType) {
      roomType = await this.prisma.roomType.create({
        data: {
          name: categoryName,
          pricePerNight: dto.pricePerNight ?? null,
        },
      });
    }

    let savedImageUrl: string | null = dto.imageUrl || null;

    if (file && file.buffer) {
      const saved = saveRoomImageFile(file.buffer);
      savedImageUrl = saved.url;
    }

    const defaultAdultsCap =
      resolvedTariffCategory?.code === 'APPARTEMENT' ? 6 : 2;

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const room = await tx.room.create({
          data: {
            number: cleanNumber,
            floor: dto.floor,
            category: categoryName,
            tariffCategoryId: resolvedTariffCategory?.id ?? null,
            status: (dto.status as unknown as RoomStatus) || RoomStatus.FREE,
            typeId: roomType.id,
            adultsCapacity: dto.adultsCapacity ?? defaultAdultsCap,
            childrenCapacity: dto.childrenCapacity ?? 0,
            bedType: dto.bedType || 'queen',
            bedsCount: dto.bedsCount ?? 1,
            surfaceM2: dto.surfaceM2 ?? null,
            view: dto.view ? dto.view.trim() : null,
            smoking: dto.smoking ?? false,
            connectingRoom: dto.connectingRoom || null,
            amenities: dto.amenities || [],
            pricePerNight: dto.pricePerNight ?? null,
            highSeasonPricePerNight: dto.highSeasonPricePerNight ?? null,
            corporatePricePerNight: dto.corporatePricePerNight ?? null,
            breakfastIncluded: dto.breakfastIncluded ?? true,
            imageUrl: savedImageUrl,
            description: dto.description || null,
            internalNote: dto.internalNote || null,
            isActive: dto.isActive !== false,
          },
          include: {
            type: true,
            tariffCategory: true,
          },
        });

        await appendChainedAuditLog(tx, {
          userId: resolvedUserId,
          action: 'ROOM_CREATE',
          entity: 'Room',
          entityId: room.id,
          before: null,
          after: {
            number: room.number,
            floor: room.floor,
            status: room.status,
            typeId: room.typeId,
            imageUrl: room.imageUrl,
            isActive: room.isActive,
          },
          ip: ip || null,
        });

        return room;
      });

      return created;
    } catch (err) {
      // Nettoyage en cas d'échec
      if (file && savedImageUrl) {
        deleteRoomImageFile(savedImageUrl);
      }
      throw err;
    }
  }

  /**
   * Modification d'une chambre avec gestion sécurisée de l'image.
   * - Envoi d'un nouveau fichier : nouveau nom unique (UUIDv4), mise à jour en base,
   *   suppression de l'ancien fichier sur disque. Si la base échoue, suppression du nouveau fichier.
   * - Modification sans image : conserve l'ancienne.
   * - Retrait de photo : suppression du fichier physique et réinitialisation en base.
   */
  async updateRoom(
    id: string,
    dto: UpdateRoomDto,
    file?: UploadedImageFile,
    userId?: string,
    ip?: string,
    role?: string,
  ) {
    const current = await this.findOne(id);

    // Le statut ne peut jamais être modifié via l'édition d'une chambre :
    // il doit passer par la machine à états (PATCH /api/rooms/:id/status) avec le rôle de l'acteur.
    if (dto.status && dto.status !== current.status) {
      const transitionCheck = isRoomStatusTransitionAllowed(
        current.status as unknown as SharedRoomStatus,
        dto.status as unknown as SharedRoomStatus,
        role ?? '',
      );
      if (!transitionCheck.allowed) {
        const msg =
          transitionCheck.reason ||
          `Transition non autorisée de ${current.status} vers ${dto.status}.`;
        if (transitionCheck.forbidden) {
          throw new ForbiddenException(msg);
        }
        throw new BadRequestException(msg);
      }
    }

    if (dto.number && dto.number.trim() !== current.number) {
      const cleanNumber = dto.number.trim();
      const duplicate = await this.prisma.room.findFirst({
        where: { number: cleanNumber, id: { not: id } },
      });
      if (duplicate) {
        throw new BadRequestException(
          `Le numéro de chambre "${cleanNumber}" est déjà attribué à une autre chambre.`,
        );
      }
    }

    let resolvedUserId: string | null = null;
    if (userId && UUID_REGEX.test(userId)) {
      const userExists = await this.prisma.user.findUnique({ where: { id: userId } });
      if (userExists) {
        resolvedUserId = userExists.id;
      }
    }

    // Gestion du type de chambre et de la catégorie tarifaire réelle si modifiés
    let targetTypeId = current.typeId;
    let resolvedTariffCategoryId: string | null | undefined = undefined;
    let resolvedCategoryName: string | undefined = dto.category?.trim();
    let autoApartmentAdultsCap: number | undefined = undefined;

    if (dto.tariffCategoryId !== undefined) {
      if (!dto.tariffCategoryId) {
        resolvedTariffCategoryId = null;
        resolvedCategoryName = resolvedCategoryName || UNCLASSIFIED_ROOM_CATEGORY;
      } else {
        const tc = await this.prisma.tariffCategory.findUnique({
          where: { id: dto.tariffCategoryId },
          select: { id: true, code: true, name: true },
        });
        if (!tc) {
          throw new BadRequestException('Catégorie tarifaire introuvable.');
        }
        resolvedTariffCategoryId = tc.id;
        resolvedCategoryName = tc.name;
        if (tc.code === 'APPARTEMENT' && dto.adultsCapacity === undefined && current.adultsCapacity < 6) {
          autoApartmentAdultsCap = 6;
        }
      }
    } else if (resolvedCategoryName) {
      const code = normalizeTariffCategoryCode(resolvedCategoryName);
      if (code) {
        const tc = await this.prisma.tariffCategory.findUnique({
          where: { code },
          select: { id: true, code: true, name: true },
        });
        if (tc) {
          resolvedTariffCategoryId = tc.id;
          resolvedCategoryName = tc.name;
          if (tc.code === 'APPARTEMENT' && dto.adultsCapacity === undefined && current.adultsCapacity < 6) {
            autoApartmentAdultsCap = 6;
          }
        }
      } else if (resolvedCategoryName === UNCLASSIFIED_ROOM_CATEGORY) {
        resolvedTariffCategoryId = null;
      }
    }

    if (resolvedCategoryName) {
      let targetType = await this.prisma.roomType.findUnique({
        where: { name: resolvedCategoryName },
      });
      if (!targetType) {
        targetType = await this.prisma.roomType.create({
          data: {
            name: resolvedCategoryName,
            pricePerNight: dto.pricePerNight ?? current.type.pricePerNight ?? null,
          },
        });
      } else if (dto.pricePerNight !== undefined && dto.pricePerNight !== targetType.pricePerNight) {
        targetType = await this.prisma.roomType.update({
          where: { id: targetType.id },
          data: { pricePerNight: dto.pricePerNight },
        });
      }
      targetTypeId = targetType.id;
    } else if (dto.pricePerNight !== undefined && dto.pricePerNight !== current.type.pricePerNight) {
      await this.prisma.roomType.update({
        where: { id: current.typeId },
        data: { pricePerNight: dto.pricePerNight },
      });
    }

    // Traitement de l'image
    let newImageUrl: string | null | undefined = undefined;
    let newlyUploadedUrl: string | null = null;

    if (file && file.buffer) {
      // 1. Enregistre le nouveau fichier avec un UUID v4
      const saved = saveRoomImageFile(file.buffer);
      newImageUrl = saved.url;
      newlyUploadedUrl = saved.url;
    } else if (dto.removeImage === true) {
      // 2. Retrait explicite de photo
      newImageUrl = null;
    } else if (dto.imageUrl !== undefined) {
      newImageUrl = dto.imageUrl || null;
    }

    try {
      // 3. Mise à jour atomique en base
      const updated = await this.prisma.$transaction(async (tx) => {
        const room = await tx.room.update({
          where: { id },
          data: {
            ...(dto.number && { number: dto.number.trim() }),
            ...(dto.floor !== undefined && { floor: dto.floor }),
            ...(resolvedCategoryName && { category: resolvedCategoryName }),
            ...(resolvedTariffCategoryId !== undefined && { tariffCategoryId: resolvedTariffCategoryId }),
            ...(dto.status && { status: dto.status as unknown as RoomStatus }),
            ...(targetTypeId && { typeId: targetTypeId }),
            ...(dto.adultsCapacity !== undefined
              ? { adultsCapacity: dto.adultsCapacity }
              : autoApartmentAdultsCap !== undefined
                ? { adultsCapacity: autoApartmentAdultsCap }
                : {}),
            ...(dto.childrenCapacity !== undefined && { childrenCapacity: dto.childrenCapacity }),
            ...(dto.bedType !== undefined && { bedType: dto.bedType }),
            ...(dto.bedsCount !== undefined && { bedsCount: dto.bedsCount }),
            ...(dto.surfaceM2 !== undefined && { surfaceM2: dto.surfaceM2 }),
            ...(dto.view !== undefined && { view: dto.view }),
            ...(dto.smoking !== undefined && { smoking: dto.smoking }),
            ...(dto.connectingRoom !== undefined && { connectingRoom: dto.connectingRoom || null }),
            ...(dto.amenities && { amenities: dto.amenities }),
            ...(dto.pricePerNight !== undefined && { pricePerNight: dto.pricePerNight }),
            ...(dto.highSeasonPricePerNight !== undefined && { highSeasonPricePerNight: dto.highSeasonPricePerNight }),
            ...(dto.corporatePricePerNight !== undefined && { corporatePricePerNight: dto.corporatePricePerNight }),
            ...(dto.breakfastIncluded !== undefined && { breakfastIncluded: dto.breakfastIncluded }),
            ...(newImageUrl !== undefined && { imageUrl: newImageUrl }),
            ...(dto.description !== undefined && { description: dto.description || null }),
            ...(dto.internalNote !== undefined && { internalNote: dto.internalNote || null }),
            ...(dto.isActive !== undefined && { isActive: dto.isActive }),
          },
          include: {
            type: true,
            tariffCategory: true,
          },
        });

        await appendChainedAuditLog(tx, {
          userId: resolvedUserId,
          action: 'ROOM_UPDATE',
          entity: 'Room',
          entityId: room.id,
          before: {
            number: current.number,
            floor: current.floor,
            status: current.status,
            typeId: current.typeId,
            imageUrl: current.imageUrl,
            isActive: current.isActive,
          },
          after: {
            number: room.number,
            floor: room.floor,
            status: room.status,
            typeId: room.typeId,
            imageUrl: room.imageUrl,
            isActive: room.isActive,
          },
          ip: ip || null,
        });

        return room;
      });

      // 4. Succès : suppression de l'ancien fichier sur disque si remplacé ou retiré
      if (file || dto.removeImage === true) {
        if (current.imageUrl && current.imageUrl !== newImageUrl) {
          deleteRoomImageFile(current.imageUrl);
        }
      }

      return updated;
    } catch (err) {
      // 5. Échec : suppression du nouveau fichier créé pour ne pas laisser d'orphelin
      if (newlyUploadedUrl) {
        deleteRoomImageFile(newlyUploadedUrl);
      }
      throw err;
    }
  }

  /**
   * Suppression définitive d'une chambre (Réservé strictement à la DIRECTION).
   * - Vérification d'absence totale d'historique (0 réservations, factures, commandes).
   * - Si historique présent : refus avec HTTP 409 Conflict.
   * - Si vierge : suppression atomique en base, journalisation dans audit_log et
   *   suppression du fichier physique de l'image sur disque.
   */
  async deleteRoom(id: string, userId?: string, ip?: string) {
    const room = await this.findOne(id);

    // BUG-021 : contrôle d'historique réel en base (réservations, factures, commandes, interventions)
    const history = await this.getRoomHistory(room.number, room.id);
    if (
      history.reservationsCount > 0 ||
      history.invoicesCount > 0 ||
      history.ordersCount > 0 ||
      history.interventionsCount > 0
    ) {
      const parts: string[] = [];
      if (history.reservationsCount > 0) {
        parts.push(`${history.reservationsCount} réservation${history.reservationsCount > 1 ? 's' : ''}`);
      }
      if (history.invoicesCount > 0) {
        parts.push(`${history.invoicesCount} facture${history.invoicesCount > 1 ? 's' : ''}`);
      }
      if (history.ordersCount > 0) {
        parts.push(`${history.ordersCount} commande${history.ordersCount > 1 ? 's' : ''}`);
      }
      if (history.interventionsCount > 0) {
        parts.push(`${history.interventionsCount} intervention${history.interventionsCount > 1 ? 's' : ''}`);
      }
      throw new ConflictException({
        statusCode: 409,
        message: `Cette chambre a ${parts.join(', ')}. Utilisez Désactiver pour la retirer sans perdre l'historique.`,
        error: 'Conflict',
        history,
        canDeactivate: true,
      });
    }

    let resolvedUserId: string | null = null;
    if (userId && UUID_REGEX.test(userId)) {
      const userExists = await this.prisma.user.findUnique({ where: { id: userId } });
      if (userExists) {
        resolvedUserId = userExists.id;
      }
    }

    // Suppression atomique
    await this.prisma.$transaction(async (tx) => {
      await appendChainedAuditLog(tx, {
        userId: resolvedUserId,
        action: 'ROOM_DELETE',
        entity: 'Room',
        entityId: room.id,
        before: {
          id: room.id,
          number: room.number,
          floor: room.floor,
          status: room.status,
          typeId: room.typeId,
          imageUrl: room.imageUrl,
          isActive: room.isActive,
          amenities: room.amenities,
        },
        after: null,
        ip: ip || null,
      });

      await tx.room.delete({
        where: { id: room.id },
      });
    });

    // Suppression du fichier image sur disque
    if (room.imageUrl) {
      deleteRoomImageFile(room.imageUrl);
    }

    return {
      success: true,
      message: `Chambre ${room.number} supprimée avec succès.`,
    };
  }

  /**
   * Modifie le statut d'une chambre selon la machine à états et la matrice des rôles (docs/roles.md).
   * Chaque transition valide est immédiatement journalisée dans la table audit_log.
   */
  async updateStatus(
    id: string,
    dto: UpdateRoomStatusDto,
    userRole: string,
    userId?: string,
    ip?: string,
  ) {
    const room = await this.findOne(id);
    const currentStatus = room.status as unknown as SharedRoomStatus;
    const targetStatus = dto.status as unknown as SharedRoomStatus;

    // 1. Vérification stricte de la transition via la machine à états
    const transitionCheck = isRoomStatusTransitionAllowed(
      currentStatus,
      targetStatus,
      userRole,
    );

    if (!transitionCheck.allowed) {
      const msg =
        transitionCheck.reason ||
        `Transition non autorisée de ${currentStatus} vers ${targetStatus} pour le rôle ${userRole}.`;
      if (transitionCheck.forbidden) {
        throw new ForbiddenException(msg);
      }
      throw new BadRequestException(msg);
    }

    // Ciblage par personne : une chambre confiée à une autre personne du Ménage
    // ne peut pas être changée par un autre compte.
    const assignedHousekeeperId = (room as any).assignedHousekeeperId as string | null | undefined;
    if (
      String(userRole || '').toUpperCase() === 'HOUSEKEEPING' &&
      assignedHousekeeperId &&
      userId &&
      assignedHousekeeperId !== userId
    ) {
      throw new ForbiddenException(
        'Cette chambre est confiée à un autre membre du Ménage aujourd’hui.',
      );
    }

    // Verrou métier strict : aucune chambre ne peut passer en MAINTENANCE
    // sans une demande d'intervention approuvée par la Direction.
    if (
      targetStatus === SharedRoomStatus.MAINTENANCE &&
      currentStatus !== SharedRoomStatus.MAINTENANCE &&
      this.prisma.roomInterventionRequest?.findFirst
    ) {
      const approvedIntervention = await this.prisma.roomInterventionRequest.findFirst({
        where: {
          roomId: id,
          status: 'APPROVED',
        },
        select: { id: true },
      });
      if (!approvedIntervention) {
        throw new ForbiddenException(
          "Aucune chambre ne peut passer en statut MAINTENANCE sans une demande d'intervention approuvée par la Direction.",
        );
      }
    }

    const trimmedReason = dto.reason?.trim();
    const nextMaintenanceReason: string | null | undefined =
      targetStatus === SharedRoomStatus.MAINTENANCE
        ? trimmedReason || 'Problème signalé'
        : currentStatus === SharedRoomStatus.MAINTENANCE || targetStatus === SharedRoomStatus.FREE
          ? null
          : undefined;

    if (
      currentStatus === targetStatus &&
      (nextMaintenanceReason === undefined || nextMaintenanceReason === room.maintenanceReason)
    ) {
      return room;
    }

    // Résolution sécurisée du userId pour la contrainte de clé étrangère audit_log_user_id_fkey
    let resolvedUserId: string | null = null;
    if (userId && UUID_REGEX.test(userId)) {
      const userExists = await this.prisma.user.findUnique({ where: { id: userId } });
      if (userExists) {
        resolvedUserId = userExists.id;
      }
    }

    const shouldClearStayCleaning =
      targetStatus !== SharedRoomStatus.OCCUPIED && Boolean((room as any).stayCleaningRequested);

    // 2. Transaction atomique : mise à jour du statut + insertion dans audit_log
    const updatedRoom = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.room.update({
        where: { id },
        data: {
          status: dto.status as unknown as RoomStatus,
          ...(nextMaintenanceReason !== undefined ? { maintenanceReason: nextMaintenanceReason } : {}),
          ...(shouldClearStayCleaning
            ? { stayCleaningRequested: false, stayCleaningRequestedAt: null }
            : {}),
        },
        include: {
          type: true,
          tariffCategory: {
            include: {
              tariffs: {
                where: { isActive: true },
                orderBy: { displayOrder: 'asc' },
              },
            },
          },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: resolvedUserId,
        action: 'ROOM_STATUS_CHANGE',
        entity: 'Room',
        entityId: room.id,
        before: {
          status: currentStatus,
          roomNumber: room.number,
        },
        after: {
          status: targetStatus,
          reason: dto.reason || null,
          roomNumber: room.number,
        },
        ip: ip || null,
      });

      return updated;
    });

    this.emitRoomStatusEvent({
      roomId: updatedRoom.id,
      roomNumber: updatedRoom.number,
      status: targetStatus,
      previousStatus: currentStatus,
      reason: targetStatus === SharedRoomStatus.MAINTENANCE ? nextMaintenanceReason ?? null : null,
      stayCleaningRequested: Boolean((updatedRoom as any).stayCleaningRequested),
      stayCleaningRequestedAt: (updatedRoom as any).stayCleaningRequestedAt
        ? new Date((updatedRoom as any).stayCleaningRequestedAt).toISOString()
        : null,
      stayCleaningCompletedAt: (updatedRoom as any).stayCleaningCompletedAt
        ? new Date((updatedRoom as any).stayCleaningCompletedAt).toISOString()
        : null,
    });

    return updatedRoom;
  }

  private async resolveExistingActorId(userId?: string): Promise<string | null> {
    if (!userId || !UUID_REGEX.test(userId)) return null;
    const userExists = await this.prisma.user.findUnique({ where: { id: userId } });
    return userExists ? userExists.id : null;
  }

  /**
   * Demande de ménage en séjour ("client sorti") par la Réception ou la Direction.
   * La chambre reste OCCUPIED et l'équipe Ménage reçoit une alerte temps réel.
   */
  async requestStayCleaning(
    id: string,
    userRole: string,
    userId?: string,
    ip?: string,
    idempotencyKey?: string,
  ) {
    const roleUpper = String(userRole || '').toUpperCase();
    if (roleUpper !== 'DIRECTION' && roleUpper !== 'RECEPTION') {
      throw new ForbiddenException(
        'Seules la Direction et la Réception peuvent signaler un client sorti pour le ménage.',
      );
    }

    const cleanKey = idempotencyKey?.trim();
    if (cleanKey && this.prisma.syncOperation?.findUnique) {
      const existingOp = await this.prisma.syncOperation.findUnique({
        where: { idempotencyKey: cleanKey },
      });
      if (existingOp?.result && existingOp.userId === userId) {
        return existingOp.result as any;
      }
    }

    const room = await this.findOne(id);
    if (room.status !== RoomStatus.OCCUPIED) {
      throw new BadRequestException(
        'Le ménage en séjour ne peut être demandé que pour une chambre actuellement occupée.',
      );
    }

    if ((room as any).stayCleaningRequested) {
      return room;
    }

    const resolvedUserId = await this.resolveExistingActorId(userId);
    const requestedAt = new Date();

    const updatedRoom = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.room.update({
        where: { id },
        data: {
          stayCleaningRequested: true,
          stayCleaningRequestedAt: requestedAt,
        },
        include: {
          type: true,
          assignedHousekeeper: { select: { id: true, fullName: true } },
          tariffCategory: {
            include: {
              tariffs: {
                where: { isActive: true },
                orderBy: { displayOrder: 'asc' },
              },
            },
          },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: resolvedUserId,
        action: 'ROOM_STAY_CLEANING_REQUESTED',
        entity: 'Room',
        entityId: room.id,
        before: {
          status: room.status,
          stayCleaningRequested: false,
          roomNumber: room.number,
        },
        after: {
          status: room.status,
          stayCleaningRequested: true,
          stayCleaningRequestedAt: requestedAt.toISOString(),
          roomNumber: room.number,
        },
        ip: ip || null,
      });

      return updated;
    });

    const requestedAtIso = updatedRoom.stayCleaningRequestedAt
      ? updatedRoom.stayCleaningRequestedAt.toISOString()
      : requestedAt.toISOString();
    const completedAtIso = updatedRoom.stayCleaningCompletedAt
      ? updatedRoom.stayCleaningCompletedAt.toISOString()
      : null;

    this.emitRoomStatusEvent({
      roomId: updatedRoom.id,
      roomNumber: updatedRoom.number,
      status: SharedRoomStatus.OCCUPIED,
      previousStatus: SharedRoomStatus.OCCUPIED,
      reason: 'Ménage demandé (client sorti)',
      stayCleaningRequested: true,
      stayCleaningRequestedAt: requestedAtIso,
      stayCleaningCompletedAt: completedAtIso,
    });

    if (this.notificationsService?.createStayCleaningNotification) {
      await this.notificationsService.createStayCleaningNotification({
        targetRoles: ['HOUSEKEEPING'],
        targetUserIds: updatedRoom.assignedHousekeeperId
          ? [updatedRoom.assignedHousekeeperId]
          : undefined,
        type: 'MENAGE_CHAMBRE_OCCUPEE_DEMANDE',
        severity: 'WARNING',
        roomNumber: updatedRoom.number,
        title: `Ménage demandé : Chambre ${updatedRoom.number} (client sorti)`,
        detail: `Chambre ${updatedRoom.number} · Étage ${updatedRoom.floor} — À nettoyer avant le retour du client`,
        link: '/chambres',
        importantAlert: true,
      });
    }

    const resultPayload = {
      ...updatedRoom,
      assignedHousekeeperName: updatedRoom.assignedHousekeeper?.fullName ?? null,
    };

    if (cleanKey && resolvedUserId && this.prisma.syncOperation?.create) {
      await this.prisma.syncOperation
        .create({
          data: {
            idempotencyKey: cleanKey,
            userId: resolvedUserId,
            result: resultPayload as any,
          },
        })
        .catch(() => undefined);
    }

    return resultPayload;
  }

  /**
   * Annulation d'une demande de ménage en séjour par la Réception ou la Direction.
   */
  async cancelStayCleaning(
    id: string,
    userRole: string,
    userId?: string,
    ip?: string,
  ) {
    const roleUpper = String(userRole || '').toUpperCase();
    if (roleUpper !== 'DIRECTION' && roleUpper !== 'RECEPTION') {
      throw new ForbiddenException(
        'Seules la Direction et la Réception peuvent annuler une demande de ménage en séjour.',
      );
    }

    const room = await this.findOne(id);
    if (!(room as any).stayCleaningRequested) {
      return room;
    }

    const resolvedUserId = await this.resolveExistingActorId(userId);

    const updatedRoom = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.room.update({
        where: { id },
        data: {
          stayCleaningRequested: false,
          stayCleaningRequestedAt: null,
        },
        include: {
          type: true,
          assignedHousekeeper: { select: { id: true, fullName: true } },
          tariffCategory: {
            include: {
              tariffs: {
                where: { isActive: true },
                orderBy: { displayOrder: 'asc' },
              },
            },
          },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: resolvedUserId,
        action: 'ROOM_STAY_CLEANING_CANCELLED',
        entity: 'Room',
        entityId: room.id,
        before: {
          status: room.status,
          stayCleaningRequested: true,
          roomNumber: room.number,
        },
        after: {
          status: room.status,
          stayCleaningRequested: false,
          roomNumber: room.number,
        },
        ip: ip || null,
      });

      return updated;
    });

    const completedAtIso = updatedRoom.stayCleaningCompletedAt
      ? updatedRoom.stayCleaningCompletedAt.toISOString()
      : null;

    this.emitRoomStatusEvent({
      roomId: updatedRoom.id,
      roomNumber: updatedRoom.number,
      status: updatedRoom.status as unknown as SharedRoomStatus,
      previousStatus: updatedRoom.status as unknown as SharedRoomStatus,
      reason: 'Demande de ménage en séjour annulée',
      stayCleaningRequested: false,
      stayCleaningRequestedAt: null,
      stayCleaningCompletedAt: completedAtIso,
    });

    if (this.notificationsService?.createStayCleaningNotification) {
      await this.notificationsService.createStayCleaningNotification({
        targetRoles: ['HOUSEKEEPING'],
        targetUserIds: updatedRoom.assignedHousekeeperId
          ? [updatedRoom.assignedHousekeeperId]
          : undefined,
        type: 'MENAGE_CHAMBRE_OCCUPEE_ANNULEE',
        severity: 'INFO',
        roomNumber: updatedRoom.number,
        title: `Demande annulée : Chambre ${updatedRoom.number}`,
        detail: `Chambre ${updatedRoom.number} · Étage ${updatedRoom.floor} — Ménage en séjour annulé par la réception`,
        link: '/chambres',
        importantAlert: false,
      });
    }

    return {
      ...updatedRoom,
      assignedHousekeeperName: updatedRoom.assignedHousekeeper?.fullName ?? null,
    };
  }

  /**
   * Validation du nettoyage d'une chambre occupée (Choix 1 strict : uniquement si stayCleaningRequested = true).
   * La chambre conserve impérativement le statut OCCUPIED et ne repasse jamais FREE.
   */
  async completeStayCleaning(
    id: string,
    userRole: string,
    userId?: string,
    ip?: string,
    idempotencyKey?: string,
  ) {
    const roleUpper = String(userRole || '').toUpperCase();
    if (!['DIRECTION', 'RECEPTION', 'HOUSEKEEPING'].includes(roleUpper)) {
      throw new ForbiddenException(
        'Seules la Direction, la Réception ou l’équipe Ménage peuvent valider le nettoyage.',
      );
    }

    const cleanKey = idempotencyKey?.trim();
    if (cleanKey && this.prisma.syncOperation?.findUnique) {
      const existingOp = await this.prisma.syncOperation.findUnique({
        where: { idempotencyKey: cleanKey },
      });
      if (existingOp?.result && existingOp.userId === userId) {
        return existingOp.result as any;
      }
    }

    const room = await this.findOne(id);
    if (
      roleUpper === 'HOUSEKEEPING' &&
      (room as any).assignedHousekeeperId &&
      userId &&
      (room as any).assignedHousekeeperId !== userId
    ) {
      throw new ForbiddenException(
        'Cette chambre est confiée à un autre membre du Ménage aujourd’hui.',
      );
    }

    if (room.status !== RoomStatus.OCCUPIED) {
      throw new BadRequestException(
        'Cette chambre n’est pas en statut occupée.',
      );
    }

    if (!(room as any).stayCleaningRequested) {
      throw new BadRequestException(
        'Aucun ménage n’a été demandé par la Réception pour cette chambre occupée.',
      );
    }

    const resolvedUserId = await this.resolveExistingActorId(userId);
    const completedAt = new Date();

    const updatedRoom = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.room.update({
        where: { id },
        data: {
          stayCleaningRequested: false,
          stayCleaningRequestedAt: null,
          stayCleaningCompletedAt: completedAt,
        },
        include: {
          type: true,
          assignedHousekeeper: { select: { id: true, fullName: true } },
          tariffCategory: {
            include: {
              tariffs: {
                where: { isActive: true },
                orderBy: { displayOrder: 'asc' },
              },
            },
          },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: resolvedUserId,
        action: 'ROOM_STAY_CLEANING_COMPLETED',
        entity: 'Room',
        entityId: room.id,
        before: {
          status: RoomStatus.OCCUPIED,
          stayCleaningRequested: true,
          roomNumber: room.number,
        },
        after: {
          status: RoomStatus.OCCUPIED,
          stayCleaningRequested: false,
          stayCleaningCompletedAt: completedAt.toISOString(),
          roomNumber: room.number,
        },
        ip: ip || null,
      });

      return updated;
    });

    const completedAtIso = updatedRoom.stayCleaningCompletedAt
      ? updatedRoom.stayCleaningCompletedAt.toISOString()
      : completedAt.toISOString();

    this.emitRoomStatusEvent({
      roomId: updatedRoom.id,
      roomNumber: updatedRoom.number,
      status: SharedRoomStatus.OCCUPIED,
      previousStatus: SharedRoomStatus.OCCUPIED,
      reason: 'Recouche effectuée (chambre occupée nettoyée)',
      stayCleaningRequested: false,
      stayCleaningRequestedAt: null,
      stayCleaningCompletedAt: completedAtIso,
    });

    if (this.notificationsService?.createStayCleaningNotification) {
      await this.notificationsService.createStayCleaningNotification({
        targetRoles: ['DIRECTION', 'RECEPTION'],
        type: 'MENAGE_CHAMBRE_OCCUPEE_TERMINE',
        severity: 'SUCCESS',
        roomNumber: updatedRoom.number,
        title: `Chambre ${updatedRoom.number} nettoyée (client en séjour)`,
        detail: `Chambre ${updatedRoom.number} · Étage ${updatedRoom.floor} — Prête pour le retour du client`,
        link: '/chambres',
        importantAlert: true,
      });
    }

    const resultPayload = {
      ...updatedRoom,
      assignedHousekeeperName: updatedRoom.assignedHousekeeper?.fullName ?? null,
    };

    if (cleanKey && resolvedUserId && this.prisma.syncOperation?.create) {
      await this.prisma.syncOperation
        .create({
          data: {
            idempotencyKey: cleanKey,
            userId: resolvedUserId,
            result: resultPayload as any,
          },
        })
        .catch(() => undefined);
    }

    return resultPayload;
  }

  /**
   * Création d'une nouvelle catégorie de chambre (Réservé à DIRECTION).
   */
  async createRoomType(dto: CreateRoomTypeDto, userId?: string, ip?: string) {
    let resolvedUserId: string | null = null;
    if (userId && UUID_REGEX.test(userId)) {
      const userExists = await this.prisma.user.findUnique({ where: { id: userId } });
      if (userExists) {
        resolvedUserId = userExists.id;
      }
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const type = await tx.roomType.create({
        data: {
          name: dto.name,
          pricePerNight: dto.pricePerNight,
        },
      });

      await appendChainedAuditLog(tx, {
        userId: resolvedUserId,
        action: 'ROOM_TYPE_CREATE',
        entity: 'RoomType',
        entityId: type.id,
        before: null,
        after: { name: type.name, pricePerNight: type.pricePerNight },
        ip: ip || null,
      });

      return type;
    });

    return created;
  }

  /**
   * Mise à jour des tarifs ou informations d'une catégorie (Réservé à DIRECTION).
   */
  async updateRoomType(
    id: string,
    dto: UpdateRoomTypeDto,
    userId?: string,
    ip?: string,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException(`Catégorie avec l’identifiant "${id}" introuvable.`);
    }

    const current = await this.prisma.roomType.findUnique({ where: { id } });
    if (!current) {
      throw new NotFoundException(`Catégorie avec l’identifiant "${id}" introuvable.`);
    }

    let resolvedUserId: string | null = null;
    if (userId && UUID_REGEX.test(userId)) {
      const userExists = await this.prisma.user.findUnique({ where: { id: userId } });
      if (userExists) {
        resolvedUserId = userExists.id;
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const type = await tx.roomType.update({
        where: { id },
        data: {
          ...(dto.name && { name: dto.name }),
          ...(dto.pricePerNight !== undefined && { pricePerNight: dto.pricePerNight }),
        },
      });

      await appendChainedAuditLog(tx, {
        userId: resolvedUserId,
        action: 'ROOM_TYPE_UPDATE',
        entity: 'RoomType',
        entityId: type.id,
        before: { name: current.name, pricePerNight: current.pricePerNight },
        after: { name: type.name, pricePerNight: type.pricePerNight },
        ip: ip || null,
      });

      return type;
    });

    return updated;
  }
}
