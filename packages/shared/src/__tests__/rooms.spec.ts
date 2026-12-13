import {
  RoomStatus,
  isRoomStatusTransitionAllowed,
  SEED_ROOMS,
  SEED_ROOM_TYPES,
  REAL_TARIFF_CATEGORIES,
  REAL_ROOM_TARIFFS,
  REAL_EXTRA_SERVICES,
  Role,
  getRoomImageUrl,
  getRoomImageAlt,
  FALLBACK_ROOM_IMAGE,
} from '../index';

describe('Règles métier des chambres & Machine à états', () => {
  describe('1. Règle absolue : interdiction de transition directe OCCUPIED -> FREE', () => {
    it('doit STRICTEMENT interdire la transition OCCUPIED vers FREE, même pour la DIRECTION', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.OCCUPIED,
        RoomStatus.FREE,
        Role.DIRECTION,
      );

      expect(result.allowed).toBe(false);
      expect(result.reason).toMatch(/passer par le nettoyage/i);
    });

    it('doit interdire la transition OCCUPIED vers FREE pour la RECEPTION', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.OCCUPIED,
        RoomStatus.FREE,
        Role.RECEPTION,
      );

      expect(result.allowed).toBe(false);
    });
  });

  describe('2. Transitions autorisées pour RECEPTION', () => {
    it('doit refuser le check-in direct hors Planning (FREE -> OCCUPIED -> 403)', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.FREE,
        RoomStatus.OCCUPIED,
        Role.RECEPTION,
      );
      expect(result.allowed).toBe(false);
      expect(result.forbidden).toBe(true);
    });

    it('doit refuser le check-out direct hors Planning (OCCUPIED -> CLEANING -> 403)', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.OCCUPIED,
        RoomStatus.CLEANING,
        Role.RECEPTION,
      );
      expect(result.allowed).toBe(false);
      expect(result.forbidden).toBe(true);
    });

    it('doit autoriser le signalement de maintenance : FREE -> MAINTENANCE', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.FREE,
        RoomStatus.MAINTENANCE,
        Role.RECEPTION,
      );
      expect(result.allowed).toBe(true);
    });

    it('doit autoriser la demande de ménage : FREE -> CLEANING', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.FREE,
        RoomStatus.CLEANING,
        Role.RECEPTION,
      );
      expect(result.allowed).toBe(true);
    });

    it('doit REFUSER (403) la validation de propreté CLEANING -> FREE : exclusivité de l’équipe Ménage', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.CLEANING,
        RoomStatus.FREE,
        Role.RECEPTION,
      );
      expect(result.allowed).toBe(false);
      expect(result.forbidden).toBe(true);
      expect(result.reason).toMatch(/réservé/i);
      expect(result.reason).toMatch(/équipe Ménage/i);
    });
  });

  describe('3. Transitions autorisées pour HOUSEKEEPING', () => {
    it('doit autoriser la remise en état libre après ménage : CLEANING -> FREE', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.CLEANING,
        RoomStatus.FREE,
        Role.HOUSEKEEPING,
      );
      expect(result.allowed).toBe(true);
    });

    it('doit REFUSER la validation de propreté à la Direction : seul le Ménage nettoie (CLEANING -> FREE)', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.CLEANING,
        RoomStatus.FREE,
        Role.DIRECTION,
      );
      expect(result.allowed).toBe(false);
      expect(result.forbidden).toBe(true);
      expect(result.reason).toMatch(/réservée à l’équipe Ménage/i);
    });

    it('doit autoriser la Direction et la Réception à signaler une chambre à nettoyer (FREE -> CLEANING)', () => {
      expect(
        isRoomStatusTransitionAllowed(RoomStatus.FREE, RoomStatus.CLEANING, Role.DIRECTION).allowed,
      ).toBe(true);
      expect(
        isRoomStatusTransitionAllowed(RoomStatus.FREE, RoomStatus.CLEANING, Role.RECEPTION).allowed,
      ).toBe(true);
    });

    it('doit interdire le check-in à HOUSEKEEPING (FREE -> OCCUPIED)', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.FREE,
        RoomStatus.OCCUPIED,
        Role.HOUSEKEEPING,
      );
      expect(result.allowed).toBe(false);
      expect(result.forbidden).toBe(true);
      expect(result.reason).toMatch(/non habilité/i);
    });

    it('doit interdire la sortie de MAINTENANCE à HOUSEKEEPING et RECEPTION (DIRECTION et MAINTENANCE uniquement)', () => {
      const hkRestore = isRoomStatusTransitionAllowed(RoomStatus.MAINTENANCE, RoomStatus.FREE, Role.HOUSEKEEPING);
      expect(hkRestore.allowed).toBe(false);
      expect(hkRestore.forbidden).toBe(true);
      expect(hkRestore.reason).toContain('Seul le directeur ou le service technique');

      const recRestore = isRoomStatusTransitionAllowed(RoomStatus.MAINTENANCE, RoomStatus.FREE, Role.RECEPTION);
      expect(recRestore.allowed).toBe(false);
      expect(recRestore.forbidden).toBe(true);
      expect(recRestore.reason).toContain('Seul le directeur ou le service technique');

      const recClean = isRoomStatusTransitionAllowed(RoomStatus.MAINTENANCE, RoomStatus.CLEANING, Role.RECEPTION);
      expect(recClean.allowed).toBe(false);
      expect(recClean.forbidden).toBe(true);

      expect(isRoomStatusTransitionAllowed(RoomStatus.MAINTENANCE, RoomStatus.FREE, Role.DIRECTION).allowed).toBe(true);
      expect(isRoomStatusTransitionAllowed(RoomStatus.MAINTENANCE, RoomStatus.FREE, Role.MAINTENANCE).allowed).toBe(true);
    });
  });

  describe('4. Transitions autorisées pour MAINTENANCE', () => {
    it('doit autoriser le passage en MAINTENANCE depuis n’importe quel état', () => {
      expect(
        isRoomStatusTransitionAllowed(RoomStatus.FREE, RoomStatus.MAINTENANCE, Role.MAINTENANCE).allowed,
      ).toBe(true);
      expect(
        isRoomStatusTransitionAllowed(RoomStatus.OCCUPIED, RoomStatus.MAINTENANCE, Role.MAINTENANCE).allowed,
      ).toBe(true);
      expect(
        isRoomStatusTransitionAllowed(RoomStatus.CLEANING, RoomStatus.MAINTENANCE, Role.MAINTENANCE).allowed,
      ).toBe(true);
    });

    it('doit autoriser la sortie de maintenance vers CLEANING ou FREE', () => {
      expect(
        isRoomStatusTransitionAllowed(RoomStatus.MAINTENANCE, RoomStatus.CLEANING, Role.MAINTENANCE).allowed,
      ).toBe(true);
      expect(
        isRoomStatusTransitionAllowed(RoomStatus.MAINTENANCE, RoomStatus.FREE, Role.MAINTENANCE).allowed,
      ).toBe(true);
    });

    it('doit interdire l’installation d’un client en chambre en maintenance (MAINTENANCE -> OCCUPIED)', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.MAINTENANCE,
        RoomStatus.OCCUPIED,
        Role.MAINTENANCE,
      );
      expect(result.allowed).toBe(false);
    });
  });

  describe('5. Rôles non habilités (RESTAURANT, COMPTABLE)', () => {
    it('doit refuser toute modification de statut au personnel RESTAURANT', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.FREE,
        RoomStatus.OCCUPIED,
        Role.RESTAURANT,
      );
      expect(result.allowed).toBe(false);
      expect(result.reason).toMatch(/non autorisé/i);
    });

    it('doit refuser toute modification de statut au rôle COMPTABLE', () => {
      const result = isRoomStatusTransitionAllowed(
        RoomStatus.CLEANING,
        RoomStatus.FREE,
        Role.COMPTABLE,
      );
      expect(result.allowed).toBe(false);
    });
  });

  describe('6. Données de référence réelles (catégories, grille tarifaire et prestations)', () => {
    it('doit définir les 3 catégories réelles sans prix de démonstration figé sur les types', () => {
      expect(SEED_ROOMS).toHaveLength(12);
      expect(SEED_ROOM_TYPES).toHaveLength(3);
      expect(SEED_ROOM_TYPES.map((t) => t.name)).toEqual(['Standard', 'Confort', 'Appartement']);
      expect(SEED_ROOM_TYPES.every((t) => t.pricePerNight === null)).toBe(true);

      expect(REAL_TARIFF_CATEGORIES.map((c) => c.code)).toEqual(['STANDARD', 'CONFORT', 'APPARTEMENT']);
      expect(REAL_ROOM_TARIFFS.find((t) => t.categoryCode === 'STANDARD' && t.guestsCount === 1)?.pricePerNightFcfa).toBe(30000);
      expect(REAL_ROOM_TARIFFS.find((t) => t.categoryCode === 'CONFORT' && t.guestsCount === 2)?.pricePerNightFcfa).toBe(40000);
      expect(
        REAL_ROOM_TARIFFS.find((t) => t.categoryCode === 'APPARTEMENT' && t.guestsCount === 3 && t.roomsUsed === 3)
          ?.pricePerNightFcfa,
      ).toBeNull();
      expect(REAL_EXTRA_SERVICES).toHaveLength(4);
    });
  });

  describe('7. Photos des 12 chambres (Unicité, traçabilité & repli)', () => {
    it('doit associer une image locale valide à chaque numéro de chambre', () => {
      expect(SEED_ROOMS).toHaveLength(12);
      for (const room of SEED_ROOMS) {
        expect(room.imageUrl).toBeDefined();
        expect(room.imageUrl).toMatch(/^assets\/images\/chambres\/chambre-\d{3}-[\w-]+\.jpg$/);
        expect(room.imageAlt).toBeDefined();
        expect(room.imageAlt.length).toBeGreaterThan(10);
      }
    });

    it('doit avoir 12 images TOUTES DIFFÉRENTES (aucune répétition d’URL)', () => {
      const urls = SEED_ROOMS.map((r) => r.imageUrl);
      const uniqueUrls = new Set(urls);
      expect(uniqueUrls.size).toBe(12);
    });

    it('doit retourner l’image spécifique via getRoomImageUrl ou le fallback', () => {
      expect(getRoomImageUrl('101')).toBe('assets/images/chambres/chambre-101-standard.jpg');
      expect(getRoomImageUrl('302')).toBe('assets/images/chambres/chambre-302-suite.jpg');
      expect(getRoomImageUrl('999')).toBe(FALLBACK_ROOM_IMAGE);

      expect(getRoomImageAlt('101')).toContain('Chambre 101');
      expect(getRoomImageAlt('999')).toContain('Chambre 999');
    });
  });
});
