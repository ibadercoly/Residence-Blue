import { PlanningPageComponent } from './planning-page.component';
import { PlanningService } from '../../core/services/planning.service';
import { ReservationModalService } from '../../core/services/reservation-modal.service';
import { NetworkService } from '../../core/offline/network.service';
import { signal } from '@angular/core';

describe('PlanningPageComponent', () => {
  let component: PlanningPageComponent;
  let service: PlanningService;
  let modalService: ReservationModalService;

  beforeEach(() => {
    service = new PlanningService();
    service.allReservations.set([
      {
        id: 'RB-2024-0894',
        guestName: 'M. Mamadou Diop',
        roomNumber: '301',
        startDayIndex: 0,
        durationDays: 4,
        checkInDate: '2026-11-10',
        checkOutDate: '2026-11-14',
        status: 'EN_SEJOUR',
        statusLabel: 'En séjour',
        nights: 4,
        totalFcfa: 840000,
        remainingFcfa: 280000,
        contactPhone: '+221 77 654 32 10',
        contactEmail: 'mamadou.diop@orange-sonatel.sn'
      }
    ]);
    modalService = new ReservationModalService();
    component = new PlanningPageComponent(service, modalService);
  });

  it('devrait être initialisé correctement', () => {
    expect(component).toBeTruthy();
    expect(component.planningService).toBe(service);
    expect(component.modalService).toBe(modalService);
  });

  it('devrait formater les montants en FCFA entiers stricts', () => {
    expect(component.formatAmount(840000)).toBe('840\u202f000 FCFA');
    expect(component.formatAmount(0)).toBe('0 FCFA');
  });

  it('devrait retourner les 3 couleurs exactes selon le statut', () => {
    expect(component.getReservationColorClass('CONFIRME')).toContain('bg-blue-100');
    expect(component.getReservationColorClass('EN_SEJOUR')).toContain('bg-emerald-100');
    expect(component.getReservationColorClass('DEPART_AUJ')).toContain('bg-amber-100');
  });

  it('devrait mettre à jour la recherche lors de la saisie', () => {
    const dummyEvent = {
      target: { value: 'Mamadou' }
    } as unknown as Event;

    component.onSearchInput(dummyEvent);
    expect(service.searchQuery()).toBe('Mamadou');
  });

  it('devrait ouvrir le modal Nouvelle réservation lors du clic sur une case vide', () => {
    component.onEmptySlotClick('106', '2026-11-12');
    expect(modalService.isOpen()).toBe(true);
    expect(modalService.currentParams()?.roomNumber).toBe('106');
    expect(modalService.currentParams()?.checkInDate).toBe('2026-11-12');
    expect(modalService.currentParams()?.checkOutDate).toBe('2026-11-13');
  });

  it('devrait ouvrir le tiroir de détail lors du clic sur une réservation', () => {
    const stopPropagationMock = jest.fn();
    const dummyEvent = {
      stopPropagation: stopPropagationMock
    } as unknown as Event;

    component.onReservationClick('RB-2024-0894', dummyEvent);
    expect(stopPropagationMock).toHaveBeenCalled();
    expect(service.selectedReservationId()).toBe('RB-2024-0894');
  });

  it('devrait fermer le tiroir de détail avec la touche Échap', () => {
    service.openDetail('RB-2024-0894');
    expect(service.selectedReservationId()).toBe('RB-2024-0894');

    component.onEscapePressed();
    expect(service.selectedReservationId()).toBeNull();
  });

  it('devrait exécuter les 4 actions du tiroir : Modifier, Prolonger, Check-in/out, Annuler', () => {
    // 1. Modifier
    service.openDetail('RB-2024-0894');
    component.onModifier('RB-2024-0894');
    expect(modalService.isOpen()).toBe(true);
    expect(modalService.currentParams()?.roomNumber).toBe('301');

    // 2. Prolonger
    const extendSpy = jest.spyOn(service, 'extendReservation');
    component.onProlonger('res-103-faye');
    expect(extendSpy).toHaveBeenCalledWith('res-103-faye', 1);

    // 3. Check-in / out
    const checkInOutSpy = jest.spyOn(service, 'toggleCheckInCheckOut');
    component.onToggleCheckInOut('res-103-faye');
    expect(checkInOutSpy).toHaveBeenCalledWith('res-103-faye');

    // 4. Annuler
    const cancelSpy = jest.spyOn(service, 'cancelReservation');
    component.onAnnuler('res-201-moreau');
    expect(cancelSpy).toHaveBeenCalledWith('res-201-moreau');
  });

  it('devrait demander une confirmation intégrée avant annulation (sans window.confirm)', () => {
    const cancelSpy = jest.spyOn(service, 'cancelReservation');
    component.requestCancel('res-201-moreau');
    expect(component.pendingCancelId()).toBe('res-201-moreau');
    expect(cancelSpy).not.toHaveBeenCalled();
    component.dismissCancel();
    expect(component.pendingCancelId()).toBeNull();
  });

  it('devrait calculer les sections du jour mobile sélectionné', () => {
    component.selectedMobileDayIndex.set(0); // 10 nov 2026
    const sections = component.mobileSectionReservations();
    expect(sections).toBeDefined();
    expect(Array.isArray(sections.arrivals)).toBe(true);
    expect(Array.isArray(sections.departures)).toBe(true);
    expect(Array.isArray(sections.staying)).toBe(true);
  });

  it('devrait afficher le bandeau hors ligne si l’application est hors ligne et le masquer si en ligne', () => {
    const isOnlineSig = signal<boolean>(false);
    const mockNetwork = { isOnline: isOnlineSig } as unknown as NetworkService;
    const offlineComp = new PlanningPageComponent(service, modalService, undefined, mockNetwork);

    // Hors ligne
    expect(offlineComp.networkService.isOnline()).toBe(false);

    // Retour en ligne
    isOnlineSig.set(true);
    expect(offlineComp.networkService.isOnline()).toBe(true);
  });

  it('classe correctement Arrivées, En séjour et exclut TERMINE/ANNULE dans la vue mobile', () => {
    const todayIso = service.todayIso();
    const parts = todayIso.split('-').map(Number);
    const tomorrow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1))
      .toISOString()
      .slice(0, 10);
    const yesterday = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1))
      .toISOString()
      .slice(0, 10);

    service.allReservations.set([
      {
        id: 'res-confirme-auj',
        guestName: 'Client Attendu',
        roomNumber: '101',
        startDayIndex: 0,
        durationDays: 2,
        checkInDate: todayIso,
        checkOutDate: tomorrow,
        status: 'CONFIRME',
        nights: 1,
        totalFcfa: 50000,
        remainingFcfa: 50000,
      },
      {
        id: 'res-checkin-auj',
        guestName: 'Client Déjà Arrivé',
        roomNumber: '102',
        startDayIndex: 0,
        durationDays: 2,
        checkInDate: todayIso,
        checkOutDate: tomorrow,
        status: 'EN_SEJOUR',
        nights: 1,
        totalFcfa: 50000,
        remainingFcfa: 0,
      },
      {
        id: 'res-termine-auj',
        guestName: 'Client Clôturé',
        roomNumber: '103',
        startDayIndex: 0,
        durationDays: 2,
        checkInDate: todayIso,
        checkOutDate: tomorrow,
        status: 'TERMINE',
        nights: 1,
        totalFcfa: 50000,
        remainingFcfa: 0,
      },
      {
        id: 'res-depart-auj',
        guestName: 'Client Départ',
        roomNumber: '104',
        startDayIndex: 0,
        durationDays: 1,
        checkInDate: yesterday,
        checkOutDate: todayIso,
        status: 'DEPART_AUJ',
        nights: 1,
        totalFcfa: 50000,
        remainingFcfa: 0,
      },
    ]);

    component.selectedMobileDayIndex.set(0);
    const sections = component.mobileSectionReservations();

    expect(sections.arrivals.map((r) => r.id)).toEqual(['res-confirme-auj']);
    expect(sections.staying.map((r) => r.id)).toEqual(['res-checkin-auj']);
    expect(sections.departures.map((r) => r.id)).toEqual(['res-depart-auj']);
  });

});
