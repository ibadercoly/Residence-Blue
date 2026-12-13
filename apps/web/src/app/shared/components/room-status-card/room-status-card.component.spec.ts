import { RoomStatusCardComponent } from './room-status-card.component';
import { RoomStatus, RoomInterventionStatus, Role } from '@residence-blue/shared';

describe('RoomStatusCardComponent', () => {
  let component: RoomStatusCardComponent;

  beforeEach(() => {
    component = new RoomStatusCardComponent();
    component.room = {
      id: 'room-101',
      number: '101',
      floor: 1,
      category: 'Standard',
      status: RoomStatus.FREE,
      amenities: ['Climatisation', 'Wi-Fi Fibre'],
      type: { id: 'type-1', name: 'Standard', pricePerNight: 35000, createdAt: new Date(), updatedAt: new Date() },
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any;
    component.currentRole = Role.DIRECTION;
  });

  it('devrait être instancié avec le menu fermé', () => {
    expect(component).toBeTruthy();
    expect(component.isMenuOpen()).toBe(false);
  });

  it('devrait basculer l\'état du menu avec toggleMenu', () => {
    component.toggleMenu();
    expect(component.isMenuOpen()).toBe(true);
    component.closeMenu();
    expect(component.isMenuOpen()).toBe(false);
  });

  it('devrait fermer le menu sur touche Escape', () => {
    component.toggleMenu();
    expect(component.isMenuOpen()).toBe(true);
    component.onEscape();
    expect(component.isMenuOpen()).toBe(false);
  });

  it('devrait fermer le menu lors du clic extérieur (onDocClick)', () => {
    component.toggleMenu();
    expect(component.isMenuOpen()).toBe(true);
    // Sans event (chemin de code fallback)
    component.onDocClick(undefined);
    expect(component.isMenuOpen()).toBe(false);
  });

  it('devrait formater les prix en FCFA sans décimaux', () => {
    const formatted = component.formatPrice(35000);
    expect(formatted).toMatch(/35[\s\u202f\u00a0]000/);
    expect(formatted).toContain('FCFA');
  });

  it('devrait émettre onEdit et fermer le menu lors de onActionEdit', () => {
    let editedRoom: any = null;
    component.onEdit.subscribe((r) => {
      editedRoom = r;
    });

    component.toggleMenu();
    component.onActionEdit();
    expect(component.isMenuOpen()).toBe(false);
    expect(editedRoom).toBe(component.room);
  });

  it('devrait émettre onDeactivate et fermer le menu lors de onActionDeactivate', () => {
    let deactivatedRoom: any = null;
    component.onDeactivate.subscribe((r) => {
      deactivatedRoom = r;
    });

    component.toggleMenu();
    component.onActionDeactivate();
    expect(component.isMenuOpen()).toBe(false);
    expect(deactivatedRoom).toBe(component.room);
  });

  it('devrait émettre onView et fermer le menu lors de onActionView', () => {
    let viewedRoom: any = null;
    component.onView.subscribe((r) => {
      viewedRoom = r;
    });

    component.toggleMenu();
    component.onActionView();
    expect(component.isMenuOpen()).toBe(false);
    expect(viewedRoom).toBe(component.room);
  });

  it('devrait émettre onReactivate et fermer le menu lors de onActionReactivate', () => {
    let reactivatedRoom: any = null;
    component.onReactivate.subscribe((r) => {
      reactivatedRoom = r;
    });

    component.toggleMenu();
    component.onActionReactivate();
    expect(component.isMenuOpen()).toBe(false);
    expect(reactivatedRoom).toBe(component.room);
  });

  it('devrait émettre onDelete et fermer le menu lors de onActionDelete', () => {
    let deletedRoom: any = null;
    component.onDelete.subscribe((r) => {
      deletedRoom = r;
    });

    component.toggleMenu();
    component.onActionDelete();
    expect(component.isMenuOpen()).toBe(false);
    expect(deletedRoom).toBe(component.room);
  });

  it('devrait émettre CLEANING quand on demande le ménage sur une chambre libre propre', () => {
    let payload: { status: RoomStatus; reason?: string } | null = null;
    component.onStatusChange.subscribe((event) => {
      payload = event;
    });

    component.onRequestRoomCleaning();

    expect(payload).toEqual({ status: RoomStatus.CLEANING, reason: 'Ménage demandé' });
  });

  it('devrait émettre FREE quand on valide le ménage sur une chambre libre sale', () => {
    let payload: { status: RoomStatus; reason?: string } | null = null;
    component.onStatusChange.subscribe((event) => {
      payload = event;
    });

    component.onValidateRoomCleaning();

    expect(payload).toEqual({ status: RoomStatus.FREE, reason: 'Ménage achevé et contrôlé' });
  });

  it('devrait réserver la validation de propreté au Ménage et à la Direction, jamais à la Réception', () => {
    component.currentRole = Role.RECEPTION;
    expect(component.canValidateCleaning).toBe(false);

    component.currentRole = Role.MAINTENANCE;
    expect(component.canValidateCleaning).toBe(false);

    component.currentRole = Role.HOUSEKEEPING;
    expect(component.canValidateCleaning).toBe(true);

    component.currentRole = Role.DIRECTION;
    expect(component.canValidateCleaning).toBe(true);
  });

  it('devrait naviguer dans le menu au clavier avec onTriggerKeydown', () => {
    // Ouvre avec ArrowDown
    component.onTriggerKeydown({ key: 'ArrowDown', preventDefault: () => {} } as KeyboardEvent);
    expect(component.isMenuOpen()).toBe(true);

    // Ferme avec Escape
    component.onTriggerKeydown({ key: 'Escape', preventDefault: () => {} } as KeyboardEvent);
    expect(component.isMenuOpen()).toBe(false);
  });
  it('masque le prix lorsque pricePerNight est null ou canViewAmounts est false', () => {
    expect(component.shouldShowPrice).toBe(false); component.canViewAmounts = true; expect(component.shouldShowPrice).toBe(true);
    component.canViewAmounts = false;
    expect(component.shouldShowPrice).toBe(false);
    component.canViewAmounts = true;
    component.room = {
      ...component.room,
      pricePerNight: null,
      type: { ...component.room.type!, pricePerNight: null },
    };
    expect(component.shouldShowPrice).toBe(false);
  });

  it('affiche le problème du Ménage en lecture seule pour Réception et le masque totalement pour Technique', () => {
    component.room = {
      ...component.room,
      activeInterventions: [
        {
          id: 'int-hk-1',
          roomId: 'room-101',
          reportedById: 'u-hk',
          reportedByName: 'Awa',
          reportedByRole: Role.HOUSEKEEPING,
          issueDescription: "Fuite d'eau — lavabo",
          status: RoomInterventionStatus.PENDING_DIRECTOR,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    };

    component.currentRole = Role.RECEPTION;
    expect(component.pendingIntervention?.id).toBe('int-hk-1');
    expect(component.isReportedByHousekeeping(component.pendingIntervention)).toBe(true);

    component.currentRole = Role.MAINTENANCE;
    expect(component.pendingIntervention).toBeNull();
  });
});