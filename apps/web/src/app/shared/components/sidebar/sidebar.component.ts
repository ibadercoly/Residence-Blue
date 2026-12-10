import { Component, EventEmitter, Input, Output, inject, signal, computed, Signal } from '@angular/core';
import { RoomsService } from '../../../core/services/rooms.service';
import { HotelSettingsService } from '../../../core/services/hotel-settings.service';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';
import {
  canViewTeamPlanning,
  getAuthorizedScreens,
  isKitchenOnlyRole,
} from '@residence-blue/shared';
import { AuthService } from '../../../core/services/auth.service';
import { ModuleConfigService, NavMenuItem } from '../../../core/services/module-config.service';
import { RestaurantV3Service } from '../../../restaurant-v3/services/restaurant-v3.service';
import { ChatService } from '../../../features/chat/chat.service';

export interface NavItem {
  path: string;
  label: string;
  icon: string;
  badge?: string | number;
}

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive],
  host: { class: 'block' },
  template: `
    @if (mobileOpen) {
      <div
        class="fixed inset-0 z-[54] bg-black/45 md:hidden"
        data-testid="sidebar-backdrop"
        aria-hidden="true"
        (click)="closeMobile.emit()"
      ></div>
    }

    <aside
      data-testid="app-sidebar-aside"
      [class]="
        'fixed left-0 top-0 h-full w-64 bg-[#2A3135] border-r border-[#334155] z-[55] md:z-50 flex flex-col justify-between shadow-[0_1px_8px_rgba(0,0,0,0.06)] transition-transform duration-200 md:translate-x-0 ' +
        (mobileOpen ? 'translate-x-0' : '-translate-x-full')
      "
      aria-label="Navigation principale"
    >
      <div class="flex flex-col min-h-0 flex-1 overflow-hidden">
        <!-- Brand Header (fixe en haut) -->
        <div class="h-20 flex items-center justify-between gap-space-md px-gutter shrink-0">
          <div class="flex items-center gap-space-md min-w-0">
            <div
              class="w-11 h-11 rounded-full bg-[#e6f3f4] p-0.5 ring-2 ring-[#4fd1c5]/40 flex items-center justify-center shadow-sm shrink-0 overflow-hidden"
              data-adapted-zone="true"
            >
              <img
                src="/assets/images/logo-residence-blue.webp"
                alt="Logo Résidences Blue"
                width="44"
                height="44"
                data-testid="sidebar-brand-logo"
                class="w-full h-full rounded-full object-cover block"
              />
            </div>
            <div class="flex flex-col justify-center min-w-0">
              <span class="font-headline-sm text-headline-sm text-[#ffffff] tracking-tight truncate leading-tight">
                Résidence Blue
              </span>
              <span class="font-label-md text-label-md text-[#e2e8f0] uppercase tracking-wider truncate">
                @if (canViewRoomsCount()) {
                  Hôtel {{ roomsCount() }} Clés &bull; Thiès
                } @else {
                  Thiès &bull; Sénégal
                }
              </span>
            </div>
          </div>

          <button
            type="button"
            class="md:hidden w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg text-[#e2e8f0] hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Fermer le menu"
            data-testid="sidebar-close-mobile"
            (click)="closeMobile.emit()"
          >
            <span class="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <!-- Navigation principale défilable avec barre de défilement visible -->
        <div class="flex-1 min-h-0 overflow-y-auto rb-sidebar-scroll px-3 py-space-sm">
          <div class="px-3 py-space-xs mb-space-xs font-label-md text-[13px] text-[#e2e8f0] uppercase tracking-wider">
            Menu Principal
          </div>
          <nav class="flex flex-col gap-1.5 pb-space-sm" data-testid="sidebar-nav">
            @for (item of activeMenuItems(); track item.route) {
              <a
                [routerLink]="item.route"
                #rla="routerLinkActive"
                routerLinkActive
                [routerLinkActiveOptions]="{ exact: item.route === '/tableau-de-bord' || item.route === '/accueil' || item.route === '/' }"
                [attr.aria-current]="rla.isActive ? 'page' : null"
                [attr.data-testid]="'nav-' + item.id"
                (click)="closeMobile.emit()"
                [class]="
                  'flex items-center gap-3.5 px-3 py-3 min-h-[48px] rounded-xl text-base font-semibold leading-snug rb-menu-entry rb-menu-color-' +
                  item.id +
                  (rla.isActive ? ' rb-menu-entry-active' : '')
                "
              >
                @if (item.id === 'messagerie') {
                  <span
                    class="material-symbols-outlined w-7 h-7 text-[28px] leading-none flex items-center justify-center shrink-0"
                    style="color: var(--couleur-menu-item);"
                    aria-hidden="true"
                  >chat</span>
                } @else {
                  <svg
                    class="rb-menu-svg-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                  >
                  @switch (item.id) {
                    @case ('dashboard') {
                      <!-- Accueil : 4 tuiles, accent sur les 2 tuiles diagonales -->
                      <rect class="accent" x="3" y="3" width="8" height="8" rx="2" />
                      <rect class="accent" x="13" y="13" width="8" height="8" rx="2" />
                      <rect x="3" y="3" width="8" height="8" rx="2" stroke="currentColor" stroke-width="1.9" />
                      <rect x="13" y="3" width="8" height="5" rx="1.8" stroke="currentColor" stroke-width="1.9" />
                      <rect x="3" y="14" width="8" height="7" rx="1.8" stroke="currentColor" stroke-width="1.9" />
                      <rect x="13" y="11" width="8" height="10" rx="2" stroke="currentColor" stroke-width="1.9" />
                    }
                    @case ('planning') {
                      <!-- Planning : calendrier avec bandeau supérieur en accent -->
                      <rect class="accent" x="3.5" y="4.5" width="17" height="5" rx="1.5" />
                      <rect x="3.5" y="4.5" width="17" height="16" rx="2.5" stroke="currentColor" stroke-width="1.9" />
                      <line x1="8" y1="2.5" x2="8" y2="6.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
                      <line x1="16" y1="2.5" x2="16" y2="6.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
                      <line x1="3.5" y1="9.5" x2="20.5" y2="9.5" stroke="currentColor" stroke-width="1.9" />
                      <circle cx="8.5" cy="13.5" r="1.1" fill="currentColor" />
                      <circle cx="12" cy="13.5" r="1.1" fill="currentColor" />
                      <circle cx="15.5" cy="13.5" r="1.1" fill="currentColor" />
                      <circle cx="8.5" cy="17" r="1.1" fill="currentColor" />
                      <circle cx="12" cy="17" r="1.1" fill="currentColor" />
                    }
                    @case ('rooms') {
                      <!-- Chambres : lit avec matelas et oreillers en accent -->
                      <rect class="accent" x="4" y="11" width="16" height="5" rx="1.5" />
                      <path d="M3 19V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
                      <path d="M3 15h18" stroke="currentColor" stroke-width="1.9" />
                      <path d="M6 11V9.5A1.5 1.5 0 0 1 7.5 8h2A1.5 1.5 0 0 1 11 9.5V11" stroke="currentColor" stroke-width="1.8" />
                      <path d="M13 11V9.5A1.5 1.5 0 0 1 14.5 8h2A1.5 1.5 0 0 1 18 9.5V11" stroke="currentColor" stroke-width="1.8" />
                    }
                    @case ('clients') {
                      <!-- Clients : duo avec silhouette principale en accent -->
                      <circle class="accent" cx="9" cy="8" r="3.5" />
                      <path class="accent" d="M3.5 19c0-3 2.5-5.2 5.5-5.2s5.5 2.2 5.5 5.2" />
                      <circle cx="9" cy="8" r="3.5" stroke="currentColor" stroke-width="1.9" />
                      <path d="M3.5 19c0-3 2.5-5.2 5.5-5.2s5.5 2.2 5.5 5.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
                      <circle cx="16.5" cy="9" r="2.5" stroke="currentColor" stroke-width="1.8" />
                      <path d="M16 14.2c2.4.2 4.3 2 4.5 4.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                    }
                    @case ('facturation') {
                      <!-- Facturation : reçu avec corps en accent -->
                      <path class="accent" d="M5 4.5h14v15l-2.3-1.6-2.4 1.6-2.3-1.6-2.3 1.6-2.4-1.6L5 19.5V4.5Z" />
                      <path d="M5 4.5h14v15l-2.3-1.6-2.4 1.6-2.3-1.6-2.3 1.6-2.4-1.6L5 19.5V4.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
                      <line x1="8.5" y1="9" x2="15.5" y2="9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
                      <line x1="8.5" y1="13" x2="13.5" y2="13" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
                    }
                    @case ('rapports') {
                      <!-- Rapports : barres analytiques avec zone en accent -->
                      <rect class="accent" x="4.5" y="13" width="3.5" height="6.5" rx="1" />
                      <rect class="accent" x="10.25" y="8" width="3.5" height="11.5" rx="1" />
                      <rect class="accent" x="16" y="4.5" width="3.5" height="15" rx="1" />
                      <rect x="4.5" y="13" width="3.5" height="6.5" rx="1" stroke="currentColor" stroke-width="1.8" />
                      <rect x="10.25" y="8" width="3.5" height="11.5" rx="1" stroke="currentColor" stroke-width="1.8" />
                      <rect x="16" y="4.5" width="3.5" height="15" rx="1" stroke="currentColor" stroke-width="1.8" />
                      <line x1="3" y1="19.5" x2="21" y2="19.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
                    }
                    @case ('parametres') {
                      <!-- Paramètres : engrenage de réglages harmonisé à la même échelle (viewBox 24x24) -->
                      <circle class="accent" cx="12" cy="12" r="5.5" />
                      <path
                        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
                        stroke="currentColor"
                        stroke-width="1.9"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                      <circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="1.9" fill="none" />
                    }
                    @case ('administration') {
                      <!-- Administration : bouclier sécurisé avec badge en accent -->
                      <path class="accent" d="M12 3.5 5 6.5v5.3c0 4.5 3 8.5 7 9.7 4-1.2 7-5.2 7-9.7V6.5l-7-3Z" />
                      <path d="M12 3.5 5 6.5v5.3c0 4.5 3 8.5 7 9.7 4-1.2 7-5.2 7-9.7V6.5l-7-3Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
                      <circle cx="12" cy="11.5" r="2.2" stroke="currentColor" stroke-width="1.8" />
                    }
                    @case ('cuisine') {
                      <!-- Cuisine : toque de chef avec dôme en accent -->
                      <path class="accent" d="M6 10.5a3.5 3.5 0 0 1 2.2-6.2A4 4 0 0 1 15.8 4.3 3.5 3.5 0 0 1 18 10.5V15H6v-4.5Z" />
                      <path d="M6 10.5a3.5 3.5 0 0 1 2.2-6.2A4 4 0 0 1 15.8 4.3 3.5 3.5 0 0 1 18 10.5V19H6v-8.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
                      <line x1="6" y1="15.5" x2="18" y2="15.5" stroke="currentColor" stroke-width="1.8" />
                      <line x1="9.5" y1="12" x2="9.5" y2="15.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                      <line x1="14.5" y1="12" x2="14.5" y2="15.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                    }
                    @default {
                      <!-- Restaurant & Bar : cloche / service avec dôme en accent -->
                      <path class="accent" d="M4.5 15a7.5 7.5 0 0 1 15 0H4.5Z" />
                      <path d="M4.5 15a7.5 7.5 0 0 1 15 0H4.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" />
                      <circle cx="12" cy="5.5" r="1.3" stroke="currentColor" stroke-width="1.8" />
                      <line x1="3" y1="18.5" x2="21" y2="18.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
                    }
                  }
                  </svg>
                }
                <span class="flex-1 truncate">{{ item.label }}</span>
                @if (item.id === 'messagerie' && unreadChatCount() > 0) {
                  <span
                    data-testid="nav-messagerie-unread-badge"
                    class="ml-auto inline-flex min-w-[22px] h-[22px] items-center justify-center rounded-full bg-[#e11d48] px-1.5 text-[11px] font-extrabold text-white shadow-sm shrink-0"
                    [attr.aria-label]="unreadChatCount() + ' message(s) non lu(s)'"
                  >
                    {{ unreadChatCount() }}
                  </span>
                }
                @if (item.id === 'restaurant' && readyOrdersCount() > 0) {
                  <span
                    data-testid="nav-restaurant-ready-badge"
                    class="ml-auto inline-flex min-w-[22px] h-[22px] items-center justify-center rounded-full bg-[#e11d48] px-1.5 text-[11px] font-extrabold text-white shadow-sm"
                    [attr.aria-label]="readyOrdersCount() + ' commande(s) prête(s) à servir'"
                  >
                    {{ readyOrdersCount() }}
                  </span>
                }
                @if (item.id === 'cuisine' && isKitchenOnly() && pendingKitchenOrdersCount() > 0) {
                  <span
                    data-testid="nav-cuisine-pending-badge"
                    class="ml-auto inline-flex min-w-[22px] h-[22px] items-center justify-center rounded-full bg-[#e11d48] px-1.5 text-[11px] font-extrabold text-white shadow-sm"
                    [attr.aria-label]="pendingKitchenOrdersCount() + ' commande(s) en attente en cuisine'"
                  >
                    {{ pendingKitchenOrdersCount() }}
                  </span>
                }
                @if (item.id === 'planning' && unreadRoomAlertsCount() > 0) {
                  <span
                    data-testid="nav-planning-alert-badge"
                    class="ml-auto inline-flex min-w-[22px] h-[22px] items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[11px] font-extrabold text-white shadow-sm"
                    [attr.aria-label]="unreadRoomAlertsCount() + ' alerte(s) chambre'"
                  >
                    {{ unreadRoomAlertsCount() }}
                  </span>
                }
              </a>
            }
          </nav>

          @if (canAccessPlanningPersonnel()) {
            <div
              class="pt-space-sm mt-space-xs border-t border-outline-variant/15"
              data-testid="sidebar-planning-personnel-section"
            >
              <a
                routerLink="/planning-personnel"
                #rlaPers="routerLinkActive"
                routerLinkActive
                [attr.aria-current]="rlaPers.isActive ? 'page' : null"
                data-testid="nav-planning-personnel"
                (click)="closeMobile.emit()"
                [class]="
                  'flex items-center gap-3.5 px-3 py-3 min-h-[48px] rounded-xl text-base font-semibold leading-snug rb-menu-entry rb-menu-color-planning' +
                  (rlaPers.isActive ? ' rb-menu-entry-active' : '')
                "
              >
                <span class="material-symbols-outlined w-7 h-7 text-[28px] leading-none flex items-center justify-center shrink-0" style="color: #5B9DF9;" aria-hidden="true">badge</span>
                <span class="flex-1 truncate">Planning personnel</span>
              </a>
            </div>
          }
        </div>
      </div>

      <!-- Pied de barre latérale : compte & déconnexion pour CUISINIER, sinon badge Version -->
      <div class="p-4 shrink-0">
        @if (!canAccessPlanningPersonnel() && isAuthenticated()) {
          <a
            routerLink="/planning-personnel"
            data-testid="nav-mon-planning"
            (click)="closeMobile.emit()"
            class="mb-2.5 w-full min-h-[48px] px-3 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-[#ffffff] text-base font-semibold flex items-center justify-center gap-2.5 transition-colors no-underline"
          >
            <span class="material-symbols-outlined w-6 h-6 text-[24px] leading-none flex items-center justify-center shrink-0" aria-hidden="true">event_note</span>
            <span>Mon planning</span>
          </a>
        }
        @if (isKitchenOnly() || isSingleScreenProfile()) {
          <div
            data-testid="sidebar-cook-footer"
            class="bg-white/10 rounded-xl p-4 flex flex-col gap-2.5"
          >
            <div class="flex flex-col min-w-0">
              <span
                data-testid="sidebar-cook-name"
                class="text-base text-[#ffffff] font-semibold leading-snug truncate"
              >
                {{ cookAccountName() }}
              </span>
              <span
                data-testid="sidebar-cook-role"
                class="text-sm text-[#e2e8f0] leading-snug truncate"
              >
                {{ isKitchenOnly() ? 'Cuisine • Temps réel' : 'Accès simplifié' }}
              </span>
            </div>
            <button
              type="button"
              data-testid="sidebar-cook-logout-btn"
              (click)="logout()"
              class="w-full min-h-[44px] py-2.5 px-3 rounded-xl bg-[#e11d48]/20 hover:bg-[#e11d48]/30 text-[#ffffff] text-base font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span class="material-symbols-outlined w-6 h-6 text-[24px] leading-none flex items-center justify-center shrink-0" aria-hidden="true">logout</span>
              <span>Se déconnecter</span>
            </button>
          </div>
        } @else {
          <div class="bg-white/10 rounded-xl p-4 flex items-center justify-between gap-2" data-testid="sidebar-version-footer">
            <div class="flex flex-col min-w-0">
              <span class="text-sm font-semibold text-[#ffffff] leading-snug">Version 1.0</span>
              <span class="text-xs sm:text-sm text-[#e2e8f0] leading-snug truncate">Légère &bull; {{ roomsCount() }} Chambres</span>
            </div>
            <span class="material-symbols-outlined w-6 h-6 text-[24px] leading-none flex items-center justify-center text-[#6fd5e2] shrink-0" aria-hidden="true">speed</span>
          </div>
        }
      </div>
    </aside>
  `,
})
export class SidebarComponent {
  @Input() mobileOpen = false;
  @Output() closeMobile = new EventEmitter<void>();

  readonly roomsService: RoomsService | null;
  readonly hotelSettingsService: HotelSettingsService | null;
  readonly roomsCount: Signal<number>;
  readonly canViewRoomsCount: Signal<boolean>;
  private readonly authService: AuthService | null;
  private readonly moduleConfig: ModuleConfigService | null;
  private readonly restaurantService: RestaurantV3Service | null;
  private readonly chatService: ChatService | null;
  readonly isKitchenOnly: Signal<boolean>;
  readonly isDirector: Signal<boolean>;
  readonly canAccessPlanningPersonnel: Signal<boolean>;
  readonly isAuthenticated: Signal<boolean>;
  readonly isSingleScreenProfile: Signal<boolean>;
  readonly cookAccountName: Signal<string>;
  readonly readyOrdersCount: Signal<number>;
  readonly pendingKitchenOrdersCount: Signal<number>;
  readonly unreadRoomAlertsCount: Signal<number>;
  readonly unreadChatCount: Signal<number>;
  readonly activeMenuItems: Signal<NavMenuItem[]>;

  readonly navItems: NavItem[] = [
    { path: '/tableau-de-bord', label: 'Tableau de bord', icon: 'dashboard' },
    { path: '/planning', label: 'Planning', icon: 'calendar_month' },
    { path: '/chambres', label: 'Chambres', icon: 'meeting_room' },
    { path: '/clients', label: 'Clients', icon: 'people' },
    { path: '/facturation', label: 'Facturation & Caisse', icon: 'receipt_long' },
    { path: '/restaurant', label: 'Restaurant & Bar', icon: 'restaurant' },
    { path: '/stocks', label: 'Stocks & Économat', icon: 'inventory_2' },
    { path: '/maintenance', label: 'Maintenance', icon: 'build' },
    { path: '/housekeeping', label: 'Housekeeping', icon: 'cleaning_services' },
    { path: '/parametres', label: 'Paramètres', icon: 'settings' },
  ];

  constructor(
    roomsServiceOverride?: RoomsService,
    authServiceOverride?: AuthService,
    moduleConfigOverride?: ModuleConfigService,
    restaurantServiceOverride?: RestaurantV3Service,
    hotelSettingsOverride?: HotelSettingsService,
  ) {
    let injectedRooms: RoomsService | null = null;
    let injectedAuth: AuthService | null = null;
    let injectedModuleConfig: ModuleConfigService | null = null;
    let injectedRestaurant: RestaurantV3Service | null = null;
    let injectedHotelSettings: HotelSettingsService | null = null;
    let injectedChat: ChatService | null = null;

    try {
      injectedRooms = inject(RoomsService, { optional: true });
    } catch {
      injectedRooms = null;
    }
    try {
      injectedAuth = inject(AuthService, { optional: true });
    } catch {
      injectedAuth = null;
    }
    try {
      injectedModuleConfig = inject(ModuleConfigService, { optional: true });
    } catch {
      injectedModuleConfig = null;
    }
    try {
      injectedRestaurant = inject(RestaurantV3Service, { optional: true });
    } catch {
      injectedRestaurant = null;
    }
    try {
      injectedHotelSettings = inject(HotelSettingsService, { optional: true });
    } catch {
      injectedHotelSettings = null;
    }
    try {
      injectedChat = inject(ChatService, { optional: true });
    } catch {
      injectedChat = null;
    }

    this.roomsService = roomsServiceOverride ?? injectedRooms;
    this.hotelSettingsService = hotelSettingsOverride ?? injectedHotelSettings;
    this.authService = authServiceOverride ?? injectedAuth;
    this.moduleConfig = moduleConfigOverride ?? injectedModuleConfig;
    this.restaurantService = restaurantServiceOverride ?? injectedRestaurant;
    this.chatService = injectedChat;

    // BUG-038 : toujours lire le nombre de clés depuis les paramètres de l'hôtel (12 par défaut),
    // jamais 0 quand un rôle sans accès aux chambres (Cuisinier) ouvre l'application.
    this.canViewRoomsCount = computed(() => {
      if (!this.authService) return true;
      return this.authService.hasScreen('chambres', 'LECTURE');
    });
    this.roomsCount = computed(() => {
      const configured = this.hotelSettingsService?.settings()?.roomCount;
      if (typeof configured === 'number' && configured > 0) {
        return configured;
      }
      const loaded = this.roomsService?.rooms()?.length ?? 0;
      return loaded > 0 ? loaded : 12;
    });
    this.isKitchenOnly = computed(() => isKitchenOnlyRole(this.authService?.currentRole()));
    this.isDirector = computed(() => this.authService?.isDirector() ?? false);
    this.canAccessPlanningPersonnel = computed(() => {
      if (this.isDirector()) return true;
      const user = this.authService?.currentUser();
      return canViewTeamPlanning(user);
    });
    this.isAuthenticated = computed(() => this.authService?.isAuthenticated() ?? false);
    this.isSingleScreenProfile = computed(() => {
      const user = this.authService?.currentUser();
      if (!user || this.isKitchenOnly() || this.authService?.isDirector()) return false;
      return getAuthorizedScreens(user).length <= 1;
    });
    this.cookAccountName = computed(
      () => this.authService?.currentUser()?.fullName || 'Cuisinier',
    );
    this.readyOrdersCount = computed(() =>
      this.restaurantService ? this.restaurantService.readyOrdersCount() : 0,
    );
    this.pendingKitchenOrdersCount = computed(() =>
      this.restaurantService && this.isKitchenOnly()
        ? this.restaurantService.pendingKitchenOrdersCount()
        : 0,
    );
    this.unreadRoomAlertsCount = computed(() =>
      this.roomsService && this.roomsService.canReceiveRoomAlerts()
        ? this.roomsService.unreadAlertsCount()
        : 0,
    );
    this.unreadChatCount = computed(() =>
      this.chatService && this.chatService.canAccessChat()
        ? this.chatService.unreadCount()
        : 0,
    );

    this.activeMenuItems =
      this.moduleConfig?.menuItems ||
      signal(
        this.navItems.slice(0, 6).map((i) => ({
          id: i.path.replace('/', ''),
          route: i.path,
          label: i.label,
          icon: i.icon,
        })),
      );
  }

  async logout(): Promise<void> {
    await this.authService?.logout();
  }
}
