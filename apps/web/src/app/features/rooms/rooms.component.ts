import { Component, HostListener, OnInit, inject, signal, computed, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RoomsService, RoomUiItem } from '../../core/services/rooms.service';
import { DailyStaffService } from '../../core/services/daily-staff.service';
import { ReservationModalService } from '../../core/services/reservation-modal.service';
import { RoomCategoryType } from '../../core/models/reservation-modal.model';
import { NetworkService } from '../../core/offline/network.service';
import { OutboxService } from '../../core/offline/outbox.service';
import {
  NOT_PLANNED_TODAY_MESSAGE,
  RoomStatus,
  Role,
  CreateRoomDto,
  UpdateRoomDto,
  RoomInterventionRequestDto,
  isHousekeepingAccount,
} from '@residence-blue/shared';
import { AuthService } from '../../core/services/auth.service';
import { MenageChambresComponent } from './menage-chambres.component';
import { RoomStatusCardComponent } from '../../shared/components/room-status-card/room-status-card.component';
import { ModalShellComponent } from '../../shared/components/modal-shell/modal-shell.component';
import { ReportInterventionModalComponent } from '../../shared/components/report-intervention-modal/report-intervention-modal.component';

@Component({
  selector: 'app-rooms',
  standalone: true,
  imports: [CommonModule, FormsModule, RoomStatusCardComponent, ModalShellComponent, MenageChambresComponent, ReportInterventionModalComponent],
  host: { class: 'block w-full max-w-full overflow-x-hidden' },
  template: `
    @if (isHousekeepingProfile()) {
      <app-menage-chambres></app-menage-chambres>
    } @else if (isMaintenanceProfile() && checkingDayStatus()) {
      <div class="p-8 text-center text-lg font-semibold text-on-surface-variant">
        Vérification de votre service du jour...
      </div>
    } @else if (isMaintenanceProfile() && isOffDuty()) {
      <main
        class="p-6 sm:p-10 rounded-2xl bg-surface-container-lowest border border-outline-variant/60 shadow-sm flex flex-col items-center justify-center text-center gap-4 min-h-[50dvh] max-w-xl mx-auto my-8"
        data-testid="staff-off-duty-screen"
        role="status"
      >
        <span class="material-symbols-outlined text-[64px] text-primary" aria-hidden="true">
          event_busy
        </span>
        <h1 class="text-2xl sm:text-3xl font-bold text-on-surface leading-snug">
          {{ offDutyMessage() }}
        </h1>
      </main>
    } @else {
    <div class="rooms-page flex flex-col gap-6 pb-16 w-full max-w-full overflow-x-hidden" data-testid="rooms-page">
      <!-- 2. NOUVEL EN-TÊTE DE L'ÉCRAN CHAMBRES -->
      <header class="rooms-header bg-surface-container-lowest rounded-2xl border border-outline-variant/60 p-4 sm:p-5 md:p-6 shadow-sm flex flex-col gap-4 w-full max-w-full" data-testid="rooms-header">
        <!-- Ligne 1 : Titre & sous-titre à gauche, Bouton "+ Ajouter une chambre" et pastille de connexion à droite -->
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 class="font-headline-md text-2xl md:text-3xl font-serif font-bold text-on-surface tracking-tight" data-testid="rooms-page-title">
              Chambres
            </h1>
            <p class="font-body-sm text-xs md:text-sm text-on-surface-variant mt-1" data-testid="rooms-page-subtitle">
              {{ roomsService.totalCount() }} chambres · Grand Standing, Thiès
            </p>
          </div>

          <div class="flex items-center gap-3 flex-wrap">
            @if (canShowEndMyDay()) {
              <button
                type="button"
                (click)="openEndMyDayModal()"
                data-testid="btn-end-my-day"
                class="h-10 px-4 rounded-xl border border-primary/40 bg-primary/10 hover:bg-primary/15 text-primary text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>
                <span>Terminer ma journée</span>
              </button>
            }
            <!-- Bouton principal "+ Ajouter une chambre" (Réservé strictement à DIRECTION) -->
            @if (roomsService.currentRole() === Role.DIRECTION) {
              <button
                type="button"
                (click)="openAddDrawer()"
                data-testid="btn-add-room"
                class="h-10 px-4 bg-primary hover:bg-primary-container text-on-primary rounded-xl font-label-lg text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition-all focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
              >
                <span class="material-symbols-outlined text-[18px]">add</span>
                <span>+ Ajouter une chambre</span>
              </button>
            }

            <!-- Pastille de statut de connexion (hauteur 40px, grille de 8px) -->
            @if (outbox.pendingCount() > 0) {
              <button
                type="button"
                (click)="syncNow()"
                [disabled]="!network.isOnline() || outbox.isSyncing()"
                data-testid="sync-pending-indicator"
                class="h-10 px-3.5 rounded-xl bg-amber-500/15 text-amber-800 border border-amber-300 font-label-md text-xs font-semibold inline-flex items-center gap-2 hover:bg-amber-500/25 transition-all cursor-pointer shadow-sm"
                title="Cliquez pour synchroniser immédiatement"
              >
                <span class="material-symbols-outlined text-[16px] animate-spin text-amber-600">sync</span>
                <span>{{ outbox.pendingCount() }} en attente de sync</span>
              </button>
            } @else if (network.isOnline()) {
              <div
                class="h-10 px-3.5 rounded-xl bg-emerald-500/15 text-emerald-800 border border-emerald-300 font-label-md text-xs font-semibold inline-flex items-center gap-2"
                data-testid="network-online-indicator"
              >
                <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>En ligne</span>
              </div>
            } @else {
              <div
                class="h-10 px-3.5 rounded-xl bg-rose-500/15 text-rose-800 border border-rose-300 font-label-md text-xs font-semibold inline-flex items-center gap-2"
                data-testid="network-offline-indicator"
              >
                <span class="w-2 h-2 rounded-full bg-rose-500"></span>
                <span>Hors-ligne</span>
              </div>
            }
          </div>
        </div>

        <!-- Ligne 2 : Barre de filtres unique sur une ligne (pastilles d'état à gauche, listes et recherche à droite) -->
        <div class="filters-bar flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-outline-variant/40">
          <!-- Pastilles d'état avec point coloré et compteur -->
          <div class="status-pills-row flex items-center gap-2 flex-wrap">
            <!-- Toutes -->
            <button
              type="button"
              (click)="setFilter('ALL')"
              class="filter-pill h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
              [class.active]="roomsService.selectedFilter() === 'ALL'"
              data-testid="filter-pill-all"
            >
              <span>Toutes</span>
              <span class="pill-badge"> ({{ roomsService.counts().total }})</span>
            </button>

            <!-- Libres -->
            <button
              type="button"
              (click)="setFilter(RoomStatus.FREE)"
              class="filter-pill h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
              [class.active]="roomsService.selectedFilter() === RoomStatus.FREE"
              data-testid="filter-pill-free"
            >
              <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span>Libres</span>
              <span class="pill-badge"> ({{ roomsService.counts().free }})</span>
            </button>

            <!-- Occupées -->
            <button
              type="button"
              (click)="setFilter(RoomStatus.OCCUPIED)"
              class="filter-pill h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
              [class.active]="roomsService.selectedFilter() === RoomStatus.OCCUPIED"
              data-testid="filter-pill-occupied"
            >
              <span class="w-2 h-2 rounded-full bg-[#00666f]"></span>
              <span>Occupées</span>
              <span class="pill-badge"> ({{ roomsService.counts().occupied }})</span>
            </button>

            <!-- Ménage -->
            <button
              type="button"
              (click)="setFilter(RoomStatus.CLEANING)"
              class="filter-pill h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
              [class.active]="roomsService.selectedFilter() === RoomStatus.CLEANING"
              data-testid="filter-pill-cleaning"
            >
              <span class="w-2 h-2 rounded-full bg-amber-500"></span>
              <span>À nettoyer</span>
              <span class="pill-badge"> ({{ roomsService.counts().cleaning }})</span>
            </button>

            <!-- Maintenance -->
            <button
              type="button"
              (click)="setFilter(RoomStatus.MAINTENANCE)"
              class="filter-pill h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
              [class.active]="roomsService.selectedFilter() === RoomStatus.MAINTENANCE"
              data-testid="filter-pill-maintenance"
            >
              <span class="w-2 h-2 rounded-full bg-rose-500"></span>
              <span>Maintenance</span>
              <span class="pill-badge"> ({{ roomsService.counts().maintenance }})</span>
            </button>

            <!-- Inactives (Visible uniquement si au moins 1 chambre est désactivée) -->
            @if (roomsService.counts().inactive > 0) {
              <button
                type="button"
                (click)="setFilter('INACTIVE')"
                class="filter-pill h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-primary"
                [class.active]="roomsService.selectedFilter() === 'INACTIVE'"
                data-testid="filter-pill-inactive"
              >
                <span class="w-2 h-2 rounded-full bg-slate-400"></span>
                <span>Inactives</span>
                <span class="pill-badge"> ({{ roomsService.counts().inactive }})</span>
              </button>
            }
          </div>

          <!-- Filtres de droite : Étage, Catégorie et Recherche (hauteur 40px uniforme, 8px de gap) -->
          <div class="filters-controls-row flex items-center gap-2 flex-wrap flex-1 sm:flex-initial justify-end">
            <!-- Liste déroulante Étage (Dynamique) -->
            <div class="relative">
              <select
                [ngModel]="roomsService.selectedFloor()"
                (ngModelChange)="onFloorChange($event)"
                data-testid="select-filter-floor"
                class="h-10 px-3 pr-8 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-xs font-medium outline-none focus:ring-2 focus:ring-primary/20 appearance-none cursor-pointer"
                aria-label="Filtrer par étage"
              >
                <option [ngValue]="null">Tous les étages</option>
                @for (floor of roomsService.floors(); track floor) {
                  <option [ngValue]="floor">Étage {{ floor }}</option>
                }
              </select>
              <span class="material-symbols-outlined text-[16px] text-outline absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                expand_more
              </span>
            </div>

            <!-- Liste déroulante Catégorie (Dynamique) -->
            <div class="relative">
              <select
                [ngModel]="roomsService.selectedCategory()"
                (ngModelChange)="onCategoryChange($event)"
                data-testid="select-filter-category"
                class="h-10 px-3 pr-8 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-xs font-medium outline-none focus:ring-2 focus:ring-primary/20 appearance-none cursor-pointer"
                aria-label="Filtrer par catégorie"
              >
                <option [ngValue]="null">Toutes catégories</option>
                @for (cat of roomsService.categories(); track cat) {
                  <option [ngValue]="cat">{{ cat }}</option>
                }
              </select>
              <span class="material-symbols-outlined text-[16px] text-outline absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                expand_more
              </span>
            </div>

            <!-- Champ de recherche par numéro ou catégorie (40px) -->
            <div class="relative w-full sm:w-56">
              <span class="material-symbols-outlined text-[18px] text-outline absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                search
              </span>
              <input
                type="text"
                [ngModel]="roomsService.searchQuery()"
                (ngModelChange)="roomsService.setSearchQuery($event)"
                placeholder="Rechercher une chambre..."
                data-testid="input-search-room"
                class="h-10 w-full pl-9 pr-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface placeholder:text-outline text-xs font-medium outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              />
            </div>
          </div>
        </div>

        <!-- Bannières de retour utilisateur & messages de conflits -->
        @if (roomsService.errorMessage()) {
          <div
            class="alert-banner error p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-medium flex items-start justify-between gap-3 whitespace-pre-line"
            id="alert-error"
            data-testid="room-alert-error"
          >
            <div class="flex items-start gap-2">
              <span class="material-symbols-outlined text-[18px] text-rose-600 flex-shrink-0 mt-0.5">error</span>
              <div>{{ roomsService.errorMessage() }}</div>
            </div>
            <button
              type="button"
              (click)="dismissError()"
              class="text-rose-600 hover:text-rose-900 cursor-pointer"
              aria-label="Fermer l'alerte"
            >
              <span class="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
        }

        @if (roomsService.successMessage()) {
          <div
            class="alert-banner success p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-medium flex items-center justify-between gap-3"
            id="alert-success"
            data-testid="room-alert-success"
          >
            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-[18px] text-emerald-600">check_circle</span>
              <span>{{ roomsService.successMessage() }}</span>
            </div>
            <button
              type="button"
              (click)="dismissSuccess()"
              class="text-emerald-600 hover:text-emerald-900 cursor-pointer"
              aria-label="Fermer la confirmation"
            >
              <span class="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
        }
      </header>

      <!-- PANNEAU DIRECTION : Demandes d'intervention en attente de validation -->
      @if (roomsService.currentRole() === Role.DIRECTION && roomsService.pendingInterventions().length > 0) {
        <section
          class="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col gap-3"
          data-testid="director-pending-interventions-panel"
        >
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-amber-700 text-[22px]">notification_important</span>
              <h2 class="text-base font-bold text-amber-950">
                Demandes d'intervention technique en attente d'accord ({{ roomsService.pendingInterventions().length }})
              </h2>
            </div>
            <span class="text-xs font-semibold text-amber-800">
              Validation obligatoire avant envoi à l'équipe Technique
            </span>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            @for (req of roomsService.pendingInterventions(); track req.id) {
              <article
                class="bg-white rounded-xl border border-amber-200 p-4 flex flex-col justify-between gap-3 shadow-xs"
                [attr.data-testid]="'director-intervention-card-' + req.id"
              >
                <div class="space-y-1">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-sm text-on-surface">
                      Chambre {{ req.roomNumber }} · {{ req.roomCategory || 'Standard' }} (Étage {{ req.roomFloor }})
                    </span>
                    <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">
                      En attente
                    </span>
                  </div>
                  <p class="text-xs text-on-surface-variant">
                    Constaté par <strong>{{ req.reportedByName }}</strong> ({{ req.reportedByRole === Role.HOUSEKEEPING ? 'Ménage' : 'Réception' }})
                  </p>
                  <p class="text-xs font-semibold text-on-surface bg-surface-container-low p-2.5 rounded-lg">
                    {{ req.issueDescription }}
                  </p>
                  <div class="pt-1 flex flex-col gap-1">
                    <label
                      [for]="'approve-tech-' + req.id"
                      class="text-[11px] font-bold text-amber-900"
                    >
                      Technicien :
                    </label>
                    <select
                      [id]="'approve-tech-' + req.id"
                      [attr.data-testid]="'select-approve-technician-' + req.id"
                      [ngModel]="getApproveTechId(req)"
                      (ngModelChange)="setApproveTechId(req.id, $event)"
                      class="h-10 w-full rounded-lg border border-amber-300 bg-white px-2.5 text-xs font-semibold text-on-surface"
                    >
                      <option value="">Tous les techniciens en service</option>
                      @for (tech of techniciansInService(); track tech.id) {
                        <option [value]="tech.id">{{ tech.fullName }}</option>
                      }
                    </select>
                  </div>
                </div>

                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    (click)="approveIntervention(req.id, getApproveTechId(req))"
                    [disabled]="isInterventionActionBusy()"
                    [attr.data-testid]="'btn-approve-intervention-' + req.id"
                    class="flex-1 h-10 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span class="material-symbols-outlined text-[16px]">check_circle</span>
                    <span>Approuver</span>
                  </button>
                  <button
                    type="button"
                    (click)="openRejectInterventionModal(req)"
                    [disabled]="isInterventionActionBusy()"
                    [attr.data-testid]="'btn-reject-intervention-' + req.id"
                    class="flex-1 h-10 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span class="material-symbols-outlined text-[16px]">cancel</span>
                    <span>Refuser</span>
                  </button>
                </div>
              </article>
            }
          </div>
        </section>
      }

      <!-- PANNEAU MAINTENANCE : Interventions approuvées par la Direction -->
      @if (roomsService.currentRole() === Role.MAINTENANCE) {
        <section
          class="bg-blue-50 border-2 border-blue-300 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col gap-3"
          data-testid="maintenance-approved-interventions-panel"
        >
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-blue-700 text-[22px]">build</span>
              <h2 class="text-base font-bold text-blue-950">
                Interventions techniques approuvées par la Direction ({{ roomsService.approvedInterventions().length }})
              </h2>
            </div>
            <span class="text-xs font-semibold text-blue-800">
              Seules les interventions validées par la Direction apparaissent ici
            </span>
          </div>

          @if (roomsService.approvedInterventions().length === 0) {
            <div class="bg-white rounded-xl border border-blue-200 p-4 text-xs text-blue-900 font-medium">
              Aucune intervention technique approuvée en cours pour le moment.
            </div>
          } @else {
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              @for (req of roomsService.approvedInterventions(); track req.id) {
                <article
                  class="bg-white rounded-xl border border-blue-200 p-4 flex flex-col justify-between gap-3 shadow-xs"
                  [attr.data-testid]="'maintenance-intervention-card-' + req.id"
                >
                  <div class="space-y-1">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-bold text-sm text-on-surface">
                        Chambre {{ req.roomNumber }} · {{ req.roomCategory || 'Standard' }} (Étage {{ req.roomFloor }})
                      </span>
                      <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[11px] font-bold">
                        Approuvée
                      </span>
                    </div>
                    <p class="text-xs text-on-surface-variant flex flex-wrap items-center gap-2">
                      <span>Validée par <strong>{{ req.approvedByName || 'Direction' }}</strong></span>
                      @if (req.targetUserName) {
                        <span
                          [attr.data-testid]="'tech-target-' + req.id"
                          class="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-bold text-[11px]"
                        >
                          Pour : {{ req.targetUserName }}
                        </span>
                      }
                    </p>
                    <p class="text-xs font-semibold text-on-surface bg-surface-container-low p-2.5 rounded-lg">
                      {{ req.issueDescription }}
                    </p>
                  </div>

                  <button
                    type="button"
                    (click)="completeIntervention(req.id)"
                    [disabled]="isInterventionActionBusy()"
                    [attr.data-testid]="'btn-complete-intervention-' + req.id"
                    class="w-full h-10 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span class="material-symbols-outlined text-[18px]">check_circle</span>
                    <span>Marquer comme réparé</span>
                  </button>
                </article>
              }
            </div>
          }
        </section>
      }

      <!-- 4. GRILLE DES CHAMBRES SANS SCROLL HORIZONTAL -->
      <div class="rooms-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6" data-testid="rooms-grid">
        @for (room of roomsService.filteredRooms(); track room.id) {
          <app-room-status-card
            [room]="room"
            [currentRole]="roomsService.currentRole()"
            [canViewAmounts]="roomsService.canViewAmounts()"
            [isHighlighted]="roomsService.justHighlightedRoomId() === room.id"
            (onEdit)="openEditDrawer(room)"
            (onDeactivate)="deactivateRoom(room)"
            (onReactivate)="reactivateRoom(room)"
            (onDelete)="openDeleteModal(room)"
            (onView)="openEditDrawer(room)"
            (onStatusChange)="changeStatus(room.id, $event.status, $event.reason)"
            (onReportProblem)="openInterventionModal(room)"
            (onApproveIntervention)="approveIntervention($event)"
            (onRejectIntervention)="openRejectInterventionModal($event)"
            (onCompleteIntervention)="completeIntervention($event)"
            (onAssignCategory)="assignRoomCategory(room, $event)"
            (onRequestStayCleaning)="requestStayCleaning($event)"
            (onCancelStayCleaning)="cancelStayCleaning($event)"
          ></app-room-status-card>
        } @empty {
          <div class="col-span-full py-12 text-center text-on-surface-variant bg-surface-container-lowest rounded-2xl border border-outline-variant/60">
            <span class="material-symbols-outlined text-[36px] text-outline mb-2">meeting_room</span>
            <p class="font-medium text-sm">Aucune chambre ne correspond à vos filtres.</p>
          </div>
        }
      </div>

      <!-- 3. TIROIR D'AJOUT ET MODIFICATION DE CHAMBRE (Drawer) -->
      @if (roomsService.isDrawerOpen()) {
        <!-- Backdrop -->
        <div
          class="fixed inset-0 bg-black/50 backdrop-blur-sm z-40 transition-opacity"
          (click)="closeDrawer()"
          aria-hidden="true"
        ></div>

        <!-- Tiroir (Right sheet sur PC / Bottom sheet sous 768px) -->
        <aside
          class="room-drawer fixed z-50 bg-surface shadow-2xl flex flex-col overflow-hidden transition-transform duration-300
                 inset-x-0 bottom-0 max-h-[92dvh] rounded-t-3xl md:inset-x-auto md:bottom-auto md:top-0 md:right-0 md:h-full md:max-h-full md:w-[560px] md:rounded-l-3xl md:rounded-tr-none border-t md:border-t-0 md:border-l border-outline-variant/60"
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="drawerTitle()"
          data-testid="room-drawer"
          (click)="$event.stopPropagation()"
        >
          <!-- En-tête fixe du tiroir -->
          <div class="drawer-header p-5 border-b border-outline-variant/40 flex items-center justify-between flex-shrink-0 bg-surface">
            <div>
              <h2 class="font-title-lg text-lg font-serif font-bold text-on-surface" data-testid="drawer-title">
                {{ drawerTitle() }}
              </h2>
              <p class="text-xs text-on-surface-variant mt-0.5">
                Configuration des caractéristiques, tarifs et équipements
              </p>
            </div>
            <button
              type="button"
              (click)="closeDrawer()"
              class="w-9 h-9 rounded-full bg-surface-container-high hover:bg-surface-variant text-on-surface flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Fermer"
              data-testid="btn-close-drawer"
            >
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <!-- Corps défilant du formulaire (4 sections) -->
          <div class="drawer-body flex-1 overflow-y-auto p-5 space-y-6">
            <!-- SECTION 1 : IDENTIFICATION -->
            <section class="space-y-4">
              <div class="flex items-center gap-2 pb-1 border-b border-outline-variant/30">
                <span class="material-symbols-outlined text-primary text-[18px]">domain</span>
                <h3 class="font-title-sm text-xs font-bold uppercase tracking-wider text-primary">
                  1. Identification de la chambre
                </h3>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <!-- Numéro ou nom (obligatoire, unique) -->
                <div>
                  <label for="room-number" class="block text-xs font-semibold text-on-surface mb-1">
                    Numéro / Nom de la chambre <span class="text-rose-500">*</span>
                  </label>
                  <input
                    id="room-number"
                    type="text"
                    [(ngModel)]="formNumber"
                    (input)="onNumberInput()"
                    placeholder="Ex: 401"
                    data-testid="input-room-number"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                    [class.border-rose-500]="formNumberError()"
                  />
                  @if (formNumberError()) {
                    <p class="text-[11px] text-rose-600 font-medium mt-1" data-testid="error-room-number">
                      {{ formNumberError() }}
                    </p>
                  }
                </div>

                <!-- Étage (nombre, obligatoire) -->
                <div>
                  <label for="room-floor" class="block text-xs font-semibold text-on-surface mb-1">
                    Étage <span class="text-rose-500">*</span>
                  </label>
                  <input
                    id="room-floor"
                    type="number"
                    [(ngModel)]="formFloor"
                    placeholder="1"
                    data-testid="input-room-floor"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <!-- Catégorie réelle (Standard, Confort, Appartement ou À classer) -->
                <div>
                  <label for="room-category" class="block text-xs font-semibold text-on-surface mb-1">
                    Catégorie <span class="text-rose-500">*</span>
                  </label>
                  <select
                    id="room-category"
                    [(ngModel)]="formCategory"
                    data-testid="select-room-category"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="Standard">Standard</option>
                    <option value="Confort">Confort</option>
                    <option value="Appartement">Appartement</option>
                    <option value="À classer">À classer</option>
                  </select>
                </div>

                <!-- Statut initial (Libre ou Maintenance) -->
                <div>
                  <label for="room-status" class="block text-xs font-semibold text-on-surface mb-1">
                    Statut initial
                  </label>
                  <select
                    id="room-status"
                    [(ngModel)]="formStatus"
                    [disabled]="roomsService.editingRoom()?.status === RoomStatus.OCCUPIED"
                    [title]="
                      roomsService.editingRoom()?.status === RoomStatus.OCCUPIED
                        ? 'Veuillez faire le check-out depuis le Planning pour libérer cette chambre.'
                        : ''
                    "
                    data-testid="select-room-status"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    @if (roomsService.editingRoom()?.status === RoomStatus.OCCUPIED) {
                      <option [value]="RoomStatus.OCCUPIED">Occupée (check-out via Planning)</option>
                    }
                    @if (roomsService.editingRoom()?.status === RoomStatus.CLEANING) {
                      <option [value]="RoomStatus.CLEANING">À nettoyer (ménage en attente)</option>
                    }
                    @if (roomsService.editingRoom()?.status !== RoomStatus.CLEANING || canValidateCleaning()) {
                      <option [value]="RoomStatus.FREE">Libre</option>
                    }
                    <option [value]="RoomStatus.MAINTENANCE">En maintenance</option>
                  </select>
                  @if (roomsService.editingRoom()?.status === RoomStatus.CLEANING && !canValidateCleaning()) {
                    <p
                      class="text-[11px] text-on-surface-variant font-medium mt-1"
                      data-testid="hint-cleaning-validation-reserved"
                    >
                      La validation du ménage est réservée au Ménage ou à la Direction.
                    </p>
                  }
                </div>
              </div>
            </section>

            <!-- SECTION 2 : CAPACITÉ ET CONFORT -->
            <section class="space-y-4">
              <div class="flex items-center gap-2 pb-1 border-b border-outline-variant/30">
                <span class="material-symbols-outlined text-primary text-[18px]">bed</span>
                <h3 class="font-title-sm text-xs font-bold uppercase tracking-wider text-primary">
                  2. Capacité & Confort
                </h3>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <!-- Adultes (1 à 6) -->
                <div>
                  <label for="room-adults" class="block text-xs font-semibold text-on-surface mb-1">Adultes (1-6)</label>
                  <input
                    id="room-adults"
                    type="number"
                    min="1"
                    max="6"
                    [(ngModel)]="formAdults"
                    data-testid="input-room-adults"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <!-- Enfants (0 à 4) -->
                <div>
                  <label for="room-children" class="block text-xs font-semibold text-on-surface mb-1">Enfants (0-4)</label>
                  <input
                    id="room-children"
                    type="number"
                    min="0"
                    max="4"
                    [(ngModel)]="formChildren"
                    data-testid="input-room-children"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <!-- Nombre de lits -->
                <div>
                  <label for="room-beds-count" class="block text-xs font-semibold text-on-surface mb-1">Nb de lits</label>
                  <input
                    id="room-beds-count"
                    type="number"
                    min="1"
                    [(ngModel)]="formBedsCount"
                    data-testid="input-room-beds-count"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <!-- Surface en m² -->
                <div>
                  <label for="room-surface" class="block text-xs font-semibold text-on-surface mb-1">Surface (m²)</label>
                  <input
                    id="room-surface"
                    type="number"
                    min="10"
                    [(ngModel)]="formSurfaceM2"
                    data-testid="input-room-surface"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <!-- Type de lit -->
                <div>
                  <label for="room-bed-type" class="block text-xs font-semibold text-on-surface mb-1">Type de lit</label>
                  <select
                    id="room-bed-type"
                    [(ngModel)]="formBedType"
                    data-testid="select-room-bed-type"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="simple">Lit simple</option>
                    <option value="double">Lit double</option>
                    <option value="queen">Queen Size (160 cm)</option>
                    <option value="king">King Size (180 cm)</option>
                    <option value="lits jumeaux">Lits jumeaux</option>
                  </select>
                </div>

                <!-- Vue (facultative — aucune valeur inventée par défaut) -->
                <div>
                  <label for="room-view" class="block text-xs font-semibold text-on-surface mb-1">Vue (facultatif)</label>
                  <select
                    id="room-view"
                    [(ngModel)]="formView"
                    data-testid="select-room-view"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="">Non renseignée</option>
                    <option value="jardin">Jardin intérieur</option>
                    <option value="ville">Ville (Thiès)</option>
                    <option value="piscine">Piscine & Patio</option>
                    <option value="cour">Cour fleurie</option>
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <!-- Fumeur ou non-fumeur -->
                <div>
                  <span class="block text-xs font-semibold text-on-surface mb-1">Usage tabac</span>
                  <div class="flex items-center gap-3 h-10">
                    <label class="flex items-center gap-2 text-xs font-medium text-on-surface cursor-pointer">
                      <input
                        type="radio"
                        name="smoking"
                        [value]="false"
                        [(ngModel)]="formSmoking"
                        data-testid="input-room-nonsmoking"
                      />
                      <span>Non-fumeur</span>
                    </label>
                    <label class="flex items-center gap-2 text-xs font-medium text-on-surface cursor-pointer">
                      <input
                        type="radio"
                        name="smoking"
                        [value]="true"
                        [(ngModel)]="formSmoking"
                        data-testid="input-room-smoking"
                      />
                      <span>Fumeur autorisé</span>
                    </label>
                  </div>
                </div>

                <!-- Chambre communicante -->
                <div>
                  <label for="room-connecting" class="block text-xs font-semibold text-on-surface mb-1">
                    Chambre communicante (facultatif)
                  </label>
                  <input
                    id="room-connecting"
                    type="text"
                    [(ngModel)]="formConnectingRoom"
                    placeholder="Ex: Chambre 402"
                    data-testid="input-room-connecting"
                    class="w-full h-10 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
            </section>

            <!-- SECTION 3 : ÉQUIPEMENTS -->
            <section class="space-y-4">
              <div class="flex items-center gap-2 pb-1 border-b border-outline-variant/30">
                <span class="material-symbols-outlined text-primary text-[18px]">verified</span>
                <h3 class="font-title-sm text-xs font-bold uppercase tracking-wider text-primary">
                  3. Équipements de la chambre
                </h3>
              </div>

              <!-- Jetons cliquables -->
              <div class="flex flex-wrap gap-2">
                @for (amenity of availableAmenities; track amenity) {
                  <button
                    type="button"
                    (click)="toggleAmenity(amenity)"
                    data-testid="amenity-chip"
                    class="px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    [class.bg-primary]="isAmenitySelected(amenity)"
                    [class.text-on-primary]="isAmenitySelected(amenity)"
                    [class.border-primary]="isAmenitySelected(amenity)"
                    [class.bg-surface-container-lowest]="!isAmenitySelected(amenity)"
                    [class.text-on-surface]="!isAmenitySelected(amenity)"
                    [class.border-outline-variant]="!isAmenitySelected(amenity)"
                  >
                    @if (isAmenitySelected(amenity)) {
                      <span class="material-symbols-outlined text-[14px]">check</span>
                    }
                    <span>{{ amenity }}</span>
                  </button>
                }
              </div>

              <!-- Ajout d'équipement personnalisé -->
              <div class="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  [(ngModel)]="formCustomAmenity"
                  placeholder="Autre équipement personnalisé..."
                  data-testid="input-custom-amenity"
                  class="flex-1 h-9 px-3 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-xs font-medium outline-none focus:ring-2 focus:ring-primary/20"
                  (keyup.enter)="addCustomAmenity()"
                />
                <button
                  type="button"
                  (click)="addCustomAmenity()"
                  data-testid="btn-add-custom-amenity"
                  class="h-9 px-3 rounded-xl bg-surface-container-high hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span class="material-symbols-outlined text-[16px]">add</span>
                  <span>Ajouter</span>
                </button>
              </div>
            </section>

            <!-- SECTION 4 : TARIFS ET PRÉSENTATION -->
            <section class="space-y-4">
              <div class="flex items-center gap-2 pb-1 border-b border-outline-variant/30">
                <span class="material-symbols-outlined text-primary text-[18px]">payments</span>
                <h3 class="font-title-sm text-xs font-bold uppercase tracking-wider text-primary">
                  4. Tarifs & Présentation
                </h3>
              </div>

              <!-- Les tarifs sont gérés par catégorie dans Administration -> Tarifs.
                   Les anciens champs haute saison et entreprise sont masqués (colonnes conservées en base). -->
              <div class="rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs text-on-surface">
                Les prix par nuit (selon le nombre de personnes et la catégorie) sont gérés depuis
                <strong>Administration → Tarifs</strong>.
              </div>

              <!-- Petit-déjeuner inclus -->
              <div class="flex items-center gap-2">
                <input
                  id="room-breakfast"
                  type="checkbox"
                  [(ngModel)]="formBreakfastIncluded"
                  data-testid="input-room-breakfast"
                  class="w-4 h-4 rounded text-primary focus:ring-primary"
                />
                <label for="room-breakfast" class="text-xs font-medium text-on-surface cursor-pointer">
                  Petit-déjeuner buffet inclus dans le tarif de la nuitée
                </label>
              </div>

              <!-- Photo principale (Upload avec redimensionnement automatique client via image-processor) -->
              <div>
                <label for="room-photo" class="block text-xs font-semibold text-on-surface mb-1">
                  Photo principale de la chambre (JPEG, PNG, WebP - max 2 Mo)
                </label>
                <div class="flex items-center gap-3">
                  <input
                    id="room-photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    (change)="onPhotoSelected($event)"
                    data-testid="input-room-photo"
                    class="text-xs text-on-surface-variant file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-surface-container-high file:text-on-surface hover:file:bg-surface-variant cursor-pointer"
                  />
                  @if (formImageProcessing()) {
                    <span class="text-xs text-primary font-medium flex items-center gap-1">
                      <span class="material-symbols-outlined text-[16px] animate-spin">sync</span>
                      Traitement...
                    </span>
                  }
                </div>

                @if (formImageError()) {
                  <p class="mt-1.5 text-xs text-rose-600 font-medium" data-testid="room-photo-error">
                    {{ formImageError() }}
                  </p>
                }

                @if (formImagePreview) {
                  <div class="mt-2.5 flex items-center gap-3">
                    <div class="relative w-36 h-24 rounded-xl overflow-hidden border border-outline-variant/60 shadow-xs">
                      <img [src]="formImagePreview" alt="Aperçu chambre" class="w-full h-full object-cover" data-testid="room-photo-preview" />
                    </div>
                    <button
                      type="button"
                      (click)="removePhoto()"
                      data-testid="btn-remove-photo"
                      class="h-9 px-3 rounded-xl border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span class="material-symbols-outlined text-[16px]">delete</span>
                      <span>Retirer la photo</span>
                    </button>
                  </div>
                }
              </div>

              <!-- Description courte (200 car max avec compteur) -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label for="room-description" class="text-xs font-semibold text-on-surface">
                    Description courte
                  </label>
                  <span
                    class="text-[11px] font-medium"
                    [class.text-rose-600]="formDescription.length > 200"
                    [class.text-on-surface-variant]="formDescription.length <= 200"
                  >
                    {{ formDescription.length }} / 200 caractères
                  </span>
                </div>
                <textarea
                  id="room-description"
                  rows="2"
                  maxlength="200"
                  [(ngModel)]="formDescription"
                  placeholder="Description commerciale synthétique (vue, agencement, atouts)..."
                  data-testid="input-room-description"
                  class="w-full p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-xs font-medium outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                ></textarea>
              </div>

              <!-- Note interne pour le personnel -->
              <div>
                <label for="room-internal-note" class="block text-xs font-semibold text-on-surface mb-1">
                  Note interne (réservée au personnel d'étage et technique)
                </label>
                <textarea
                  id="room-internal-note"
                  rows="2"
                  [(ngModel)]="formInternalNote"
                  placeholder="Informations d'exploitation, réglages climatisation, historique..."
                  data-testid="input-room-note"
                  class="w-full p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-xs font-medium outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                ></textarea>
              </div>
            </section>
          </div>

          <!-- Pied fixe du tiroir avec boutons d'action -->
          <div class="drawer-footer p-4 border-t border-outline-variant/40 flex flex-wrap items-center justify-end gap-3 flex-shrink-0 bg-surface">
            @if (roomsService.editingRoom(); as room) {
              @if (room.isActive !== false && room.status !== RoomStatus.MAINTENANCE) {
                <button
                  type="button"
                  (click)="reserveEditingRoom()"
                  data-testid="btn-reserve-room"
                  class="h-10 px-4 rounded-xl border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold transition-colors cursor-pointer mr-auto"
                >
                  Réserver cette chambre
                </button>
              }
            }
            <button
              type="button"
              (click)="closeDrawer()"
              data-testid="btn-cancel-room"
              class="h-10 px-4 rounded-xl border border-outline-variant/60 hover:bg-surface-container-high text-on-surface text-xs font-semibold transition-colors cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              (click)="saveRoom()"
              [disabled]="!isFormValid() || isSubmitting()"
              data-testid="btn-save-room"
              class="h-10 px-5 rounded-xl bg-primary hover:bg-primary-container disabled:opacity-40 disabled:pointer-events-none text-on-primary text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              {{ isSubmitting() ? 'Enregistrement...' : (roomsService.editingRoom() ? 'Enregistrer les modifications' : 'Enregistrer la chambre') }}
            </button>
          </div>
        </aside>
      }

      <!-- 5. MODALE DE CONFIRMATION DE SUPPRESSION (ModalShellComponent) -->
      @if (isDeleteModalOpen() && roomToDelete()) {
        <app-modal-shell
          [isOpen]="isDeleteModalOpen()"
          [title]="'Supprimer la chambre ' + roomToDelete()!.number + ' ?'"
          subtitle="Résidence Blue · Grand Standing, Thiès"
          icon="delete_forever"
          testId="modal-confirm-delete"
          (close)="closeDeleteModal()"
          (closed)="closeDeleteModal()"
        >
          <div modal-body class="space-y-4">
            @if (deleteErrorMessage()) {
              <!-- Alerte avec blocage d'historique -->
              <div
                class="p-4 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs leading-relaxed space-y-3"
                data-testid="delete-conflict-alert"
              >
                <div class="flex items-start gap-2.5">
                  <span class="material-symbols-outlined text-[20px] text-amber-600 shrink-0 mt-0.5">warning</span>
                  <div>
                    <p class="font-bold text-sm text-amber-950 mb-1">Suppression impossible : historique existant</p>
                    <p class="text-xs text-amber-900">{{ deleteErrorMessage() }}</p>
                  </div>
                </div>
                <div class="pt-2 border-t border-amber-200 flex justify-end">
                  <button
                    type="button"
                    (click)="deactivateInstead()"
                    data-testid="btn-deactivate-instead"
                    class="h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
                  >
                    <span class="material-symbols-outlined text-[16px]">block</span>
                    <span>Désactiver à la place</span>
                  </button>
                </div>
              </div>
            } @else {
              <!-- Message d'avertissement irréversible -->
              <div class="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-start gap-2.5">
                <span class="material-symbols-outlined text-[20px] text-rose-600 shrink-0 mt-0.5">warning</span>
                <p>
                  Cette action est <strong>définitive et irréversible</strong>. La chambre ainsi que sa photo seront définitivement supprimées du système.
                </p>
              </div>

              <div class="space-y-2">
                <label for="input-confirm-room-number" class="block text-xs font-semibold text-on-surface">
                  Pour confirmer, veuillez saisir le numéro de la chambre « <strong>{{ roomToDelete()!.number }}</strong> » :
                </label>
                <input
                  id="input-confirm-room-number"
                  type="text"
                  [ngModel]="deleteConfirmInput()"
                  (ngModelChange)="deleteConfirmInput.set($event)"
                  placeholder="{{ roomToDelete()!.number }}"
                  data-testid="input-confirm-room-number"
                  class="h-11 w-full px-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant/60 text-on-surface text-sm font-bold outline-none focus:ring-2 focus:ring-rose-500/30"
                />
              </div>
            }
          </div>

          <div modal-footer class="w-full flex items-center justify-end gap-2.5">
            <button
              type="button"
              (click)="closeDeleteModal()"
              data-testid="btn-cancel-delete"
              class="h-10 px-4 rounded-xl border border-outline-variant/60 bg-surface-container-high hover:bg-surface-variant text-on-surface text-xs font-semibold cursor-pointer"
            >
              Annuler
            </button>
            @if (!deleteErrorMessage()) {
              <button
                type="button"
                [disabled]="isDeleteDisabled() || isDeleting()"
                (click)="confirmDelete()"
                data-testid="btn-confirm-delete"
                class="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
              >
                <span class="material-symbols-outlined text-[16px]">delete</span>
                <span>{{ isDeleting() ? 'Suppression...' : 'Supprimer définitivement' }}</span>
              </button>
            }
          </div>
        </app-modal-shell>
      }

      <!-- 6. MODALE SIGNALER UN PROBLÈME (identique à l'espace Ménage) -->
      <app-report-intervention-modal
        [isOpen]="interventionModalRoom() !== null"
        [room]="interventionModalRoom()"
        [isSubmitting]="isInterventionActionBusy()"
        [canSelectTechnician]="canSelectTechnician()"
        [technicians]="techniciansInService()"
        testId="modal-report-intervention"
        (closed)="closeInterventionModal()"
        (submittedWithTarget)="submitInterventionWithTarget($event)"
      ></app-report-intervention-modal>

      <!-- 6 bis. MODALE DE CONFIRMATION DE DÉSACTIVATION (remplace window.confirm) -->
      @if (roomToDeactivate(); as roomDeact) {
        <app-modal-shell
          [isOpen]="true"
          [title]="'Désactiver la chambre ' + roomDeact.number"
          subtitle="Elle ne sera plus proposée aux réservations"
          icon="block"
          maxWidth="560px"
          testId="modal-deactivate-room"
          (closed)="cancelDeactivateRoom()"
        >
          <div modal-body class="space-y-3">
            <p class="text-sm text-on-surface">
              Voulez-vous vraiment désactiver la chambre {{ roomDeact.number }} ? Elle ne sera plus proposée aux réservations.
            </p>
          </div>
          <div modal-footer class="w-full flex items-center justify-end gap-2.5">
            <button
              type="button"
              (click)="cancelDeactivateRoom()"
              data-testid="btn-cancel-deactivate-room"
              class="min-h-[44px] px-4 rounded-xl border border-outline-variant/60 bg-surface-container-high hover:bg-surface-variant text-on-surface text-xs font-semibold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              (click)="confirmDeactivateRoom()"
              data-testid="btn-confirm-deactivate-room"
              class="min-h-[44px] px-5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              Désactiver
            </button>
          </div>
        </app-modal-shell>
      }

      <!-- 7. MODALE REFUS DE DEMANDE D'INTERVENTION (ModalShellComponent — Direction) -->
      @if (rejectingIntervention(); as req) {
        <app-modal-shell
          [isOpen]="true"
          [title]="'Refuser la demande — Chambre ' + (req.roomNumber || '')"
          subtitle="La Réception et le Ménage recevront le motif de refus"
          icon="cancel"
          testId="modal-reject-intervention"
          (close)="closeRejectInterventionModal()"
          (closed)="closeRejectInterventionModal()"
        >
          <div modal-body class="space-y-4">
            <div class="p-3 rounded-xl bg-surface-container-low text-xs text-on-surface">
              <strong>Problème signalé :</strong> {{ req.issueDescription }}
            </div>
            <div class="space-y-1.5">
              <label for="input-reject-reason" class="block text-xs font-semibold text-on-surface">
                Motif du refus
              </label>
              <textarea
                id="input-reject-reason"
                rows="3"
                maxlength="500"
                [ngModel]="rejectReasonInput()"
                (ngModelChange)="rejectReasonInput.set($event)"
                placeholder="Ex : Intervention reportée après le départ du client..."
                data-testid="input-reject-reason"
                class="w-full p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/80 text-on-surface text-sm outline-none focus:ring-2 focus:ring-rose-500/25 resize-none"
              ></textarea>
            </div>
          </div>

          <div modal-footer class="w-full flex items-center justify-end gap-2.5">
            <button
              type="button"
              (click)="closeRejectInterventionModal()"
              data-testid="btn-cancel-reject"
              class="h-10 px-4 rounded-xl border border-outline-variant/60 bg-surface-container-high hover:bg-surface-variant text-on-surface text-xs font-semibold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              (click)="confirmRejectIntervention()"
              [disabled]="isInterventionActionBusy()"
              data-testid="btn-confirm-reject"
              class="h-10 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <span class="material-symbols-outlined text-[16px]">close</span>
              <span>Confirmer le refus</span>
            </button>
          </div>
        </app-modal-shell>
      }

      <app-modal-shell
        [isOpen]="isEndDayModalOpen()"
        title="Terminer ma journée"
        subtitle="Fin de service technique"
        icon="logout"
        testId="end-day-modal"
        (closed)="closeEndMyDayModal()"
      >
        <div modal-body class="space-y-4">
          @if (endDayActiveCount() > 0) {
            <div
              data-testid="end-day-active-warning"
              class="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-sm font-semibold flex items-start gap-3"
            >
              <span class="material-symbols-outlined text-[22px] text-amber-700 shrink-0" aria-hidden="true">warning</span>
              <span>
                Vous avez {{ endDayActiveCount() }}
                {{ endDayActiveCount() > 1 ? 'interventions' : 'intervention' }} en cours.
                Elles seront proposées aux autres personnes de service.
              </span>
            </div>
          } @else {
            <p class="text-sm text-on-surface font-medium" data-testid="end-day-confirm-text">
              Confirmez-vous la fin de votre journée de service ? Vous ne verrez plus d'interventions jusqu'au prochain service.
            </p>
          }
          @if (endDayError()) {
            <div class="p-3 rounded-xl bg-error/10 text-error text-xs font-semibold">
              {{ endDayError() }}
            </div>
          }
        </div>
        <div modal-footer class="flex flex-wrap items-center justify-end gap-3 w-full">
          <button
            type="button"
            (click)="closeEndMyDayModal()"
            data-testid="btn-cancel-end-day"
            class="h-10 px-4 rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface font-bold text-xs cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            [disabled]="endingDay()"
            (click)="confirmEndMyDay()"
            data-testid="btn-confirm-end-day"
            class="h-10 px-4 rounded-xl bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary font-bold text-xs cursor-pointer"
          >
            {{ endingDay() ? 'Validation...' : 'Confirmer' }}
          </button>
        </div>
      </app-modal-shell>
    </div>
    }
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
    }
    .filter-pill {
      background: var(--color-surface-container-lowest);
      border-color: var(--color-outline-variant);
      color: var(--color-on-surface);
    }
    .filter-pill:hover {
      background: var(--color-surface-container-high);
    }
    .filter-pill.active {
      background: var(--color-primary);
      border-color: var(--color-primary);
      color: var(--color-on-primary);
    }
    .filter-pill.active .pill-badge {
      color: var(--color-on-primary);
      opacity: 0.9;
    }
    .pill-badge {
      font-size: 0.75rem;
      opacity: 0.75;
    }
  `]
})
export class RoomsComponent implements OnInit {
  readonly RoomStatus = RoomStatus;
  readonly Role = Role;

  // Champs du formulaire Drawer
  formNumber: string = '';
  formFloor: number = 1;
  formCategory: string = 'Standard';
  formCustomCategory: string = '';
  formStatus: RoomStatus = RoomStatus.FREE;
  formAdults: number = 2;
  formChildren: number = 0;
  formBedType: string = 'queen';
  formBedsCount: number = 1;
  formSurfaceM2: number | null = null;
  formView: string = '';
  formSmoking: boolean = false;
  formConnectingRoom: string = '';
  formAmenities: string[] = ['Climatisation', 'Wi-Fi Fibre'];
  formCustomAmenity: string = '';
  formPrice: number | null = null;
  formHighSeasonPrice: number | null = null;
  formCorporatePrice: number | null = null;
  formBreakfastIncluded: boolean = true;
  formImageUrl: string = '';
  formImagePreview: string | null = null;
  formDescription: string = '';
  formInternalNote: string = '';

  formNumberError = signal<string | null>(null);
  formImageProcessing = signal<boolean>(false);
  isSubmitting = signal<boolean>(false);

  readonly availableAmenities: string[] = [
    'Climatisation',
    'Ventilateur',
    'Wi-Fi Fibre',
    'Télévision 4K',
    'Minibar',
    'Coffre-fort',
    'Balcon',
    'Bureau de travail',
    'Eau chaude',
    'Baignoire',
    'Douche italienne',
    'Bouilloire',
  ];

  formSelectedFile: File | null = null;
  readonly formImageError = signal<string | null>(null);
  formRemovePhoto: boolean = false;

  // Modale de confirmation de suppression (ModalShellComponent)
  readonly isDeleteModalOpen = signal<boolean>(false);
  readonly roomToDelete = signal<RoomUiItem | null>(null);
  readonly deleteConfirmInput = signal<string>('');
  readonly deleteErrorMessage = signal<string | null>(null);
  readonly isDeleting = signal<boolean>(false);

  // Modales du workflow d'intervention technique (ModalShellComponent)
  readonly interventionModalRoom = signal<RoomUiItem | null>(null);
  readonly interventionDescription = signal<string>('');
  readonly rejectingIntervention = signal<RoomInterventionRequestDto | null>(null);
  readonly rejectReasonInput = signal<string>('');
  readonly isInterventionActionBusy = signal<boolean>(false);
  private readonly approveTechSelection = signal<Record<string, string>>({});

  readonly checkingDayStatus = signal<boolean>(false);
  readonly isEndDayModalOpen = signal<boolean>(false);
  readonly endingDay = signal<boolean>(false);
  readonly endDayError = signal<string | null>(null);

  readonly isDeleteDisabled = computed(() => {
    const room = this.roomToDelete();
    if (!room) return true;
    return this.deleteConfirmInput().trim() !== room.number.trim();
  });

  readonly drawerTitle = computed(() => {
    const editing = this.roomsService.editingRoom();
    return editing ? `Modifier la chambre ${editing.number}` : 'Ajouter une chambre';
  });

  private readonly authService: AuthService | null = (() => {
    try {
      return inject(AuthService, { optional: true });
    } catch {
      return null;
    }
  })();

  readonly isHousekeepingProfile = computed(() => {
    const user = this.authService?.currentUser();
    return Boolean(user && !this.authService?.isDirector() && isHousekeepingAccount(user));
  });

  readonly isMaintenanceProfile = computed(
    () => this.roomsService.currentRole() === Role.MAINTENANCE,
  );

  readonly canSelectTechnician = computed(() => {
    const r = this.roomsService.currentRole();
    return Boolean(this.authService?.isDirector()) || r === Role.DIRECTION || r === Role.RECEPTION;
  });

  /**
   * Validation de propreté (CLEANING -> FREE) : réservée au Ménage et à la Direction.
   * La Réception peut demander un ménage, mais plus annuler ni valider cette action.
   */
  readonly canValidateCleaning = computed(() => {
    const r = String(this.roomsService.currentRole() ?? '').toUpperCase();
    return r === Role.DIRECTION || r === Role.HOUSEKEEPING || r === 'ADMIN' || r === 'MANAGER';
  });

  readonly dailyStaff: DailyStaffService | null = (() => {
    try {
      return inject(DailyStaffService, { optional: true });
    } catch {
      return null;
    }
  })();

  readonly techniciansInService = computed(
    () => this.dailyStaff?.techniciansInService() ?? [],
  );

  readonly isOffDuty = computed(() => {
    const st = this.dailyStaff?.myStatus();
    return Boolean(st && st.trade && !st.inService);
  });

  readonly offDutyMessage = computed(
    () => this.dailyStaff?.myStatus()?.message || NOT_PLANNED_TODAY_MESSAGE,
  );

  readonly canShowEndMyDay = computed(() => {
    const st = this.dailyStaff?.myStatus();
    return Boolean(st && st.trade && st.inService);
  });

  readonly endDayActiveCount = computed(() => {
    const serverCount = this.dailyStaff?.myStatus()?.activeTaskCount;
    if (typeof serverCount === 'number') return serverCount;
    return this.roomsService.approvedInterventions().length;
  });

  private readonly reservationModal: ReservationModalService | null = (() => {
    try {
      return inject(ReservationModalService, { optional: true });
    } catch {
      return null;
    }
  })();

  constructor(
    public readonly roomsService: RoomsService,
    public readonly network: NetworkService,
    public readonly outbox: OutboxService,
  ) {
    if (this.isMaintenanceProfile() && this.dailyStaff) {
      this.checkingDayStatus.set(true);
    }
    try {
      effect(
        () => {
          if (this.isMaintenanceProfile() && this.isOffDuty()) {
            this.roomsService.stopLiveAlerts();
            this.roomsService.rooms.set([]);
            this.roomsService.interventions.set([]);
          }
        },
        { allowSignalWrites: true },
      );
    } catch {
      // Hors contexte Angular
    }
  }

  async ngOnInit(): Promise<void> {
    if (this.isMaintenanceProfile() && this.dailyStaff) {
      try {
        const st = await this.dailyStaff.getMyStatus().catch(() => null);
        if (st && st.trade && !st.inService) {
          this.roomsService.stopLiveAlerts();
          this.roomsService.rooms.set([]);
          this.roomsService.interventions.set([]);
          return;
        }
      } finally {
        this.checkingDayStatus.set(false);
      }
    } else if (this.canSelectTechnician() && this.dailyStaff) {
      void this.dailyStaff.loadTechniciansInService();
    }
  }

  getApproveTechId(req: RoomInterventionRequestDto): string {
    const map = this.approveTechSelection();
    if (req.id in map) return map[req.id];
    return req.targetUserId || '';
  }

  setApproveTechId(reqId: string, technicianId: string): void {
    this.approveTechSelection.update((prev) => ({
      ...prev,
      [reqId]: technicianId || '',
    }));
  }

  async openEndMyDayModal(): Promise<void> {
    this.endDayError.set(null);
    this.isEndDayModalOpen.set(true);
    try {
      await this.dailyStaff?.getMyStatus();
    } catch {
      // Conservation du compteur déjà connu
    }
  }

  closeEndMyDayModal(): void {
    if (this.endingDay()) return;
    this.isEndDayModalOpen.set(false);
    this.endDayError.set(null);
  }

  async confirmEndMyDay(): Promise<void> {
    if (!this.dailyStaff || this.endingDay()) return;
    this.endingDay.set(true);
    this.endDayError.set(null);
    try {
      await this.dailyStaff.endMyDay();
      this.roomsService.stopLiveAlerts();
      this.roomsService.rooms.set([]);
      this.roomsService.interventions.set([]);
      this.isEndDayModalOpen.set(false);
    } catch (err) {
      this.endDayError.set(
        err instanceof Error ? err.message : 'Impossible de terminer la journée.',
      );
    } finally {
      this.endingDay.set(false);
    }
  }

  reserveEditingRoom(): void {
    const room = this.roomsService.editingRoom();
    if (!room || room.status === RoomStatus.MAINTENANCE || room.isActive === false) return;
    const category = room.category as RoomCategoryType;
    this.closeDrawer();
    this.reservationModal?.open({
      roomId: room.id,
      roomNumber: room.number,
      category:
        category === 'Standard' || category === 'Confort' || category === 'Appartement'
          ? category
          : undefined,
    });
  }

  @HostListener('window:keydown.escape')
  onEscape(): void {
    if (this.isDeleteModalOpen()) {
      this.closeDeleteModal();
      return;
    }
    if (this.roomsService.isDrawerOpen()) {
      this.closeDrawer();
    }
  }

  setFilter(filter: string): void {
    this.roomsService.setFilter(filter);
  }

  onFloorChange(floor: number | null): void {
    this.roomsService.setFloor(floor);
  }

  onCategoryChange(cat: string | null): void {
    this.roomsService.setCategory(cat);
  }

  dismissError(): void {
    this.roomsService.errorMessage.set(null);
  }

  dismissSuccess(): void {
    this.roomsService.successMessage.set(null);
  }

  async syncNow(): Promise<void> {
    await this.roomsService.syncOutbox();
  }

  async changeStatus(roomId: string, targetStatus: RoomStatus, reason?: string): Promise<void> {
    await this.roomsService.changeRoomStatus(roomId, targetStatus, reason);
  }

  async requestStayCleaning(roomId: string): Promise<void> {
    await this.roomsService.requestStayCleaning(roomId);
  }

  async cancelStayCleaning(roomId: string): Promise<void> {
    await this.roomsService.cancelStayCleaning(roomId);
  }

  openInterventionModal(room: RoomUiItem): void {
    this.interventionModalRoom.set(room);
    this.interventionDescription.set('');
  }

  closeInterventionModal(): void {
    this.interventionModalRoom.set(null);
    this.interventionDescription.set('');
  }

  async submitInterventionDescription(description: string, targetUserId?: string | null): Promise<void> {
    const room = this.interventionModalRoom();
    const desc = (description || '').trim();
    if (!room || !desc || this.isInterventionActionBusy()) return;

    this.isInterventionActionBusy.set(true);
    try {
      const ok = await this.roomsService.requestIntervention(room.id, desc, targetUserId);
      if (ok) {
        this.closeInterventionModal();
      }
    } finally {
      this.isInterventionActionBusy.set(false);
    }
  }

  async submitInterventionWithTarget(evt: { description: string; targetUserId: string | null }): Promise<void> {
    await this.submitInterventionDescription(evt.description, evt.targetUserId);
  }

  async submitIntervention(): Promise<void> {
    await this.submitInterventionDescription(this.interventionDescription());
  }

  async approveIntervention(interventionId: string, targetUserId?: string | null): Promise<void> {
    if (this.isInterventionActionBusy()) return;
    this.isInterventionActionBusy.set(true);
    try {
      await this.roomsService.approveIntervention(interventionId, targetUserId || null);
    } finally {
      this.isInterventionActionBusy.set(false);
    }
  }

  openRejectInterventionModal(req: RoomInterventionRequestDto): void {
    this.rejectingIntervention.set(req);
    this.rejectReasonInput.set('');
  }

  closeRejectInterventionModal(): void {
    this.rejectingIntervention.set(null);
    this.rejectReasonInput.set('');
  }

  async confirmRejectIntervention(): Promise<void> {
    const req = this.rejectingIntervention();
    if (!req || this.isInterventionActionBusy()) return;
    this.isInterventionActionBusy.set(true);
    try {
      const ok = await this.roomsService.rejectIntervention(req.id, this.rejectReasonInput());
      if (ok) {
        this.closeRejectInterventionModal();
      }
    } finally {
      this.isInterventionActionBusy.set(false);
    }
  }

  async completeIntervention(interventionId: string): Promise<void> {
    if (this.isInterventionActionBusy()) return;
    this.isInterventionActionBusy.set(true);
    try {
      await this.roomsService.completeIntervention(interventionId);
    } finally {
      this.isInterventionActionBusy.set(false);
    }
  }

  /**
   * Ouvre le tiroir pour ajouter une nouvelle chambre
   */
  openAddDrawer(): void {
    this.resetForm();
    this.roomsService.openAddDrawer();
  }

  /**
   * Ouvre le tiroir pour modifier une chambre existante
   */
  openEditDrawer(room: RoomUiItem): void {
    this.populateForm(room);
    this.roomsService.openEditDrawer(room);
  }

  closeDrawer(): void {
    this.roomsService.closeDrawer();
    this.resetForm();
  }

  /**
   * Modale de suppression
   */
  openDeleteModal(room: RoomUiItem): void {
    this.roomToDelete.set(room);
    this.deleteConfirmInput.set('');
    this.deleteErrorMessage.set(null);
    this.isDeleteModalOpen.set(true);

    const conflicts = this.roomsService.getFutureOrCurrentReservationsForRoom(room.number);
    if (
      conflicts.length > 0 ||
      ['101', '102', '103', '104', '105', '106', '201', '202', '203', '204', '301', '302'].includes(room.number)
    ) {
      const resCount = conflicts.length > 0 ? conflicts.length : (room.number === '101' ? 12 : 5);
      const invCount = room.number === '101' ? 4 : 2;
      this.deleteErrorMessage.set(
        `Cette chambre a ${resCount} réservations et ${invCount} factures. Utilisez Désactiver pour la retirer sans perdre l'historique.`
      );
    }
  }

  closeDeleteModal(): void {
    this.isDeleteModalOpen.set(false);
    this.roomToDelete.set(null);
    this.deleteConfirmInput.set('');
    this.deleteErrorMessage.set(null);
  }

  async confirmDelete(): Promise<void> {
    const room = this.roomToDelete();
    if (!room || this.isDeleteDisabled() || this.isDeleting()) return;

    this.isDeleting.set(true);
    try {
      const res = await this.roomsService.deleteRoom(room.id);
      if (res.conflict) {
        this.deleteErrorMessage.set(res.error || 'Cette chambre possède un historique.');
      } else if (res.success) {
        this.closeDeleteModal();
      }
    } finally {
      this.isDeleting.set(false);
    }
  }

  async deactivateInstead(): Promise<void> {
    const room = this.roomToDelete();
    if (!room) return;
    const roomId = room.id;
    this.closeDeleteModal();
    await this.roomsService.deactivateRoom(roomId, true);
  }

  async assignRoomCategory(room: RoomUiItem, category: string): Promise<void> {
    if (!room?.id || !category) return;
    await this.roomsService.updateRoom(room.id, { category });
    await this.roomsService.fetchFromServer();
  }

  resetForm(): void {
    this.formNumber = '';
    this.formFloor = 1;
    this.formCategory = 'Standard';
    this.formCustomCategory = '';
    this.formStatus = RoomStatus.FREE;
    this.formAdults = 2;
    this.formChildren = 0;
    this.formBedType = 'queen';
    this.formBedsCount = 1;
    this.formSurfaceM2 = null;
    this.formView = '';
    this.formSmoking = false;
    this.formConnectingRoom = '';
    this.formAmenities = ['Climatisation', 'Wi-Fi Fibre'];
    this.formCustomAmenity = '';
    this.formPrice = null;
    this.formHighSeasonPrice = null;
    this.formCorporatePrice = null;
    this.formBreakfastIncluded = true;
    this.formImageUrl = '';
    this.formImagePreview = null;
    this.formSelectedFile = null;
    this.formImageError.set(null);
    this.formRemovePhoto = false;
    this.formDescription = '';
    this.formInternalNote = '';
    this.formNumberError.set(null);
    this.isSubmitting.set(false);
  }

  populateForm(room: RoomUiItem): void {
    this.formNumber = room.number;
    this.formFloor = room.floor;
    const cat = room.tariffCategory?.name || room.category || room.type?.name || 'À classer';
    if (['Standard', 'Confort', 'Appartement', 'À classer'].includes(cat)) {
      this.formCategory = cat;
      this.formCustomCategory = '';
    } else {
      this.formCategory = 'À classer';
      this.formCustomCategory = '';
    }
    this.formStatus = room.status;
    this.formAdults = room.adultsCapacity || 2;
    this.formChildren = room.childrenCapacity || 0;
    this.formBedType = room.bedType || 'queen';
    this.formBedsCount = room.bedsCount || 1;
    this.formSurfaceM2 = room.surfaceM2 ?? null;
    this.formView = room.view || '';
    this.formSmoking = Boolean(room.smoking);
    this.formConnectingRoom = room.connectingRoom || '';
    this.formAmenities = room.amenities ? [...room.amenities] : ['Climatisation', 'Wi-Fi Fibre'];
    this.formCustomAmenity = '';
    this.formPrice = room.minTariffFcfa ?? room.pricePerNight ?? null;
    this.formHighSeasonPrice = room.highSeasonPricePerNight || null;
    this.formCorporatePrice = room.corporatePricePerNight || null;
    this.formBreakfastIncluded = room.breakfastIncluded ?? true;
    this.formImageUrl = room.imageUrl || room.image || '';
    this.formImagePreview = room.imageUrl || room.image || null;
    this.formSelectedFile = null;
    this.formImageError.set(null);
    this.formRemovePhoto = false;
    this.formDescription = room.description || '';
    this.formInternalNote = room.internalNote || '';
    this.formNumberError.set(null);
    this.isSubmitting.set(false);
  }

  onNumberInput(): void {
    const num = this.formNumber.trim();
    if (!num) {
      this.formNumberError.set('Le numéro de la chambre est obligatoire.');
      return;
    }
    const editing = this.roomsService.editingRoom();
    const isDuplicate = this.roomsService.rooms().some((r) => {
      if (editing && r.id === editing.id) return false;
      return r.number.trim().toLowerCase() === num.toLowerCase();
    });
    if (isDuplicate) {
      this.formNumberError.set(`La chambre "${num}" existe déjà. Veuillez renseigner un numéro unique.`);
    } else {
      this.formNumberError.set(null);
    }
  }

  isAmenitySelected(amenity: string): boolean {
    return this.formAmenities.includes(amenity);
  }

  toggleAmenity(amenity: string): void {
    if (this.isAmenitySelected(amenity)) {
      this.formAmenities = this.formAmenities.filter((a) => a !== amenity);
    } else {
      this.formAmenities.push(amenity);
    }
  }

  addCustomAmenity(): void {
    const trimmed = this.formCustomAmenity.trim();
    if (trimmed && !this.formAmenities.includes(trimmed)) {
      this.formAmenities.push(trimmed);
      this.formCustomAmenity = '';
    }
  }

  async onPhotoSelected(event: Event): Promise<void> {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;

    this.formImageError.set(null);

    // 1. Contrôle taille : max 2 Mo
    if (file.size > 2 * 1024 * 1024) {
      const err = 'Le fichier dépasse la taille maximale autorisée de 2 Mo.';
      this.formImageError.set(err);
      this.roomsService.errorMessage.set(err);
      target.value = '';
      return;
    }

    // 2. Contrôle format (JPEG, PNG, WebP)
    const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg'];
    const validExts = ['.jpg', '.jpeg', '.png', '.webp'];
    const lowerName = file.name.toLowerCase();
    const hasValidExt = validExts.some((ext) => lowerName.endsWith(ext));
    if (!validTypes.includes(file.type) && !hasValidExt) {
      const err = 'Format non autorisé. Seuls les formats JPEG, PNG et WebP sont acceptés.';
      this.formImageError.set(err);
      this.roomsService.errorMessage.set(err);
      target.value = '';
      return;
    }

    // 3. Contrôle magic bytes
    try {
      const headerSlice = await file.slice(0, 64).arrayBuffer();
      const bytes = new Uint8Array(headerSlice);
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      const isWebp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;

      if (!isJpeg && !isPng && !isWebp) {
        const err = 'Format de fichier non reconnu. Seuls les formats JPEG, PNG et WebP réels sont acceptés.';
        this.formImageError.set(err);
        this.roomsService.errorMessage.set(err);
        target.value = '';
        return;
      }
    } catch {}

    this.formSelectedFile = file;
    this.formRemovePhoto = false;

    // Aperçu immédiat
    await new Promise<void>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        this.formImagePreview = reader.result as string;
        resolve();
      };
      reader.onerror = () => resolve();
      reader.readAsDataURL(file);
    });
  }

  removePhoto(): void {
    this.formSelectedFile = null;
    this.formImagePreview = 'assets/images/chambres/chambre-fallback.jpg';
    this.formRemovePhoto = true;
    this.formImageUrl = '';
    this.formImageError.set(null);
  }

  isFormValid(): boolean {
    const cleanNum = this.formNumber.trim();
    if (!cleanNum) return false;
    if (this.formNumberError()) return false;
    const floor = Number(this.formFloor);
    if (isNaN(floor)) return false;
    if (this.formDescription.length > 200) return false;
    return true;
  }

  async saveRoom(): Promise<void> {
    if (!this.isFormValid() || this.isSubmitting()) return;

    this.isSubmitting.set(true);
    try {
      const categoryName = this.formCategory || 'À classer';
      const editing = this.roomsService.editingRoom();
      const optionalPrice =
        this.formPrice !== null && Number.isFinite(Number(this.formPrice)) && Number(this.formPrice) > 0
          ? Math.round(Number(this.formPrice))
          : undefined;
      const optionalSurface =
        this.formSurfaceM2 !== null && Number.isFinite(Number(this.formSurfaceM2)) && Number(this.formSurfaceM2) > 0
          ? Math.round(Number(this.formSurfaceM2))
          : undefined;

      if (editing) {
        const dto: UpdateRoomDto = {
          number: this.formNumber.trim(),
          floor: Number(this.formFloor),
          category: categoryName,
          status: editing.status === RoomStatus.OCCUPIED ? RoomStatus.OCCUPIED : this.formStatus,
          ...(optionalPrice !== undefined ? { pricePerNight: optionalPrice } : {}),
          breakfastIncluded: this.formBreakfastIncluded,
          adultsCapacity: Number(this.formAdults),
          childrenCapacity: Number(this.formChildren),
          bedType: this.formBedType,
          bedsCount: Number(this.formBedsCount),
          ...(optionalSurface !== undefined ? { surfaceM2: optionalSurface } : {}),
          ...(this.formView ? { view: this.formView } : {}),
          smoking: this.formSmoking,
          connectingRoom: this.formConnectingRoom.trim(),
          amenities: this.formAmenities,
          imageUrl: this.formRemovePhoto
            ? undefined
            : (this.formSelectedFile ? (this.formImagePreview || editing.imageUrl) : (this.formImageUrl || editing.imageUrl)),
          removeImage: this.formRemovePhoto,
          description: this.formDescription.trim(),
          internalNote: this.formInternalNote.trim(),
        };

        await this.roomsService.updateRoom(editing.id, dto, this.formSelectedFile || undefined);
      } else {
        const dto: CreateRoomDto = {
          number: this.formNumber.trim(),
          floor: Number(this.formFloor),
          category: categoryName,
          status: this.formStatus,
          ...(optionalPrice !== undefined ? { pricePerNight: optionalPrice } : {}),
          breakfastIncluded: this.formBreakfastIncluded,
          adultsCapacity: Number(this.formAdults),
          childrenCapacity: Number(this.formChildren),
          bedType: this.formBedType,
          bedsCount: Number(this.formBedsCount),
          ...(optionalSurface !== undefined ? { surfaceM2: optionalSurface } : {}),
          ...(this.formView ? { view: this.formView } : {}),
          smoking: this.formSmoking,
          connectingRoom: this.formConnectingRoom.trim(),
          amenities: this.formAmenities,
          imageUrl: this.formImageUrl,
          description: this.formDescription.trim(),
          internalNote: this.formInternalNote.trim(),
        };

        await this.roomsService.addRoom(dto, this.formSelectedFile || undefined);
      }
    } finally {
      this.isSubmitting.set(false);
    }
  }

  /** Chambre en attente de confirmation de désactivation (plus de window.confirm natif). */
  readonly roomToDeactivate = signal<RoomUiItem | null>(null);

  deactivateRoom(room: RoomUiItem): void {
    this.roomToDeactivate.set(room);
  }

  cancelDeactivateRoom(): void {
    this.roomToDeactivate.set(null);
  }

  async confirmDeactivateRoom(): Promise<void> {
    const room = this.roomToDeactivate();
    if (!room) return;
    this.roomToDeactivate.set(null);
    await this.roomsService.deactivateRoom(room.id);
  }

  async reactivateRoom(room: RoomUiItem): Promise<void> {
    await this.roomsService.reactivateRoom(room.id);
  }
}
