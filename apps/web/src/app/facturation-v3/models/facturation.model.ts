import {
  BillingLineCategory,
  BillingPaymentMethod,
  BillingSortField,
  BillingSortOrder,
  BillingSummaryCard,
} from '@residence-blue/shared';

export interface CategoryOption {
  value: BillingLineCategory;
  label: string;
}

export interface PaymentMethodOption {
  value: BillingPaymentMethod;
  label: string;
  needsRef: boolean;
}

export interface StatusBadgeStyle {
  label: string;
  bg: string;
  text: string;
  border: string;
}

export const BILLING_CATEGORY_OPTIONS: readonly CategoryOption[] = [
  { value: 'HEBERGEMENT', label: 'Hébergement' },
  { value: 'RESTAURANT', label: 'Restaurant' },
  { value: 'PISCINE', label: 'Piscine' },
  { value: 'BLANCHISSERIE', label: 'Blanchisserie' },
  { value: 'AUTRES', label: 'Autres' },
] as const;

export const BILLING_PAYMENT_METHOD_OPTIONS: readonly PaymentMethodOption[] = [
  { value: 'CASH', label: 'Espèces', needsRef: false },
  { value: 'ORANGE_MONEY', label: 'Orange Money', needsRef: true },
  { value: 'WAVE', label: 'Wave', needsRef: true },
  { value: 'CARD', label: 'Carte', needsRef: false },
  { value: 'BANK_TRANSFER', label: 'Virement', needsRef: true },
] as const;

export function hasPotentialCardPan(raw?: string | null): boolean {
  if (!raw) return false;
  const compact = raw.replace(/[\s-]/g, '');
  return /^\d{13,19}$/.test(compact);
}

export function formatFcfaPlain(amount: number): string {
  const safe = Math.round(amount || 0);
  return `${safe.toLocaleString('fr-FR')} FCFA`;
}

export function billingStatusBadge(
  row: Pick<BillingSummaryCard, 'status' | 'documentType' | 'isIssued' | 'balanceFcfa'>,
): StatusBadgeStyle {
  if (row.documentType === 'CREDIT_NOTE') {
    return {
      label: 'Avoir',
      bg: 'var(--rb-badge-err-bg, #ffdad6)',
      text: 'var(--rb-badge-err-text, #93000a)',
      border: 'var(--rb-badge-err-border, #f4b4ae)',
    };
  }
  if (row.status === 'CANCELLED') {
    return {
      label: 'Annulée',
      bg: 'var(--rb-badge-cancel-bg, #e3ecee)',
      text: 'var(--rb-badge-cancel-text, #3d494a)',
      border: 'var(--rb-badge-cancel-border, #bdc9ca)',
    };
  }
  if (row.status === 'PAID' || row.balanceFcfa <= 0) {
    return row.isIssued
      ? {
          label: 'Émise',
          bg: 'var(--rb-badge-ok-bg, #d8f0f2)',
          text: 'var(--rb-badge-ok-text, #004f56)',
          border: 'var(--rb-badge-ok-border, #9fd0d4)',
        }
      : {
          label: 'Soldée à clôturer',
          bg: 'var(--rb-badge-ok-bg, #d8f0f2)',
          text: 'var(--rb-badge-ok-text, #004f56)',
          border: 'var(--rb-badge-ok-border-strong, #00666f)',
        };
  }
  if (row.status === 'PARTIAL') {
    return {
      label: 'Partielle',
      bg: 'var(--rb-badge-warn-bg, #fef3c7)',
      text: 'var(--rb-badge-warn-text, #78350f)',
      border: 'var(--rb-badge-warn-border, #fcd34d)',
    };
  }
  return {
    label: 'À régler',
    bg: 'var(--rb-badge-err-bg, #ffdad6)',
    text: 'var(--rb-badge-err-text, #93000a)',
    border: 'var(--rb-badge-err-border, #f4b4ae)',
  };
}

export function nextSortState(
  currentField: BillingSortField,
  currentOrder: BillingSortOrder,
  clickedField: BillingSortField,
): { sortBy: BillingSortField; sortOrder: BillingSortOrder } {
  if (currentField === clickedField) {
    return { sortBy: clickedField, sortOrder: currentOrder === 'asc' ? 'desc' : 'asc' };
  }
  return {
    sortBy: clickedField,
    sortOrder: clickedField === 'balance' ? 'desc' : 'asc',
  };
}

export const BILLING_SHARED_TABLE_STYLES = `
  :host {
    display: block;
    width: 100%;
    min-width: 0;
    background-color: rgb(var(--rb-surface, 243 250 254));
    color: rgb(var(--rb-on-surface, 22 29 32));
    font-family: 'Manrope', sans-serif;
  }

  .rb-wrap {
    width: 100%;
    max-width: 1380px;
    margin: 0 auto;
    padding: 16px;
    box-sizing: border-box;
  }

  @media (min-width: 768px) {
    .rb-wrap {
      padding: 24px 28px;
    }
  }

  .rb-title {
    font-family: 'Newsreader', serif;
    color: rgb(var(--rb-on-surface, 22 29 32));
    letter-spacing: -0.01em;
  }

  .rb-card {
    background-color: rgb(var(--rb-surface-container-lowest, 255 255 255));
    border: 1px solid rgb(var(--rb-outline-variant, 189 201 202));
    border-radius: 12px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .rb-btn {
    min-height: 44px;
    padding: 8px 14px;
    border-radius: 8px;
    font-weight: 700;
    font-size: 13px;
    line-height: 1.2;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
    text-decoration: none;
    box-sizing: border-box;
    transition: background-color 150ms ease, border-color 150ms ease;
  }

  .rb-btn-sm {
    min-height: 32px;
    padding: 4px 10px;
    border-radius: 7px;
    font-weight: 700;
    font-size: 12px;
    line-height: 1.2;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    cursor: pointer;
    text-decoration: none;
    box-sizing: border-box;
    white-space: nowrap;
  }

  @media (max-width: 767px) {
    .rb-btn-sm {
      min-height: 44px;
    }
  }

  .rb-btn-primary {
    background-color: #00666f;
    color: #ffffff;
    border: 1px solid #00666f;
  }

  .rb-btn-primary:hover {
    background-color: #005158;
  }

  .rb-btn-outline {
    background-color: rgb(var(--rb-surface-container-lowest, 255 255 255));
    color: rgb(var(--rb-primary, 0 102 111));
    border: 1px solid rgb(var(--rb-primary, 0 102 111));
  }

  .rb-btn-outline:hover {
    background-color: rgb(var(--rb-surface-container-low, 230 243 244));
  }

  .rb-pill {
    min-height: 44px;
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 700;
    border: 1px solid rgb(var(--rb-outline-variant, 189 201 202));
    background-color: rgb(var(--rb-surface-container-lowest, 255 255 255));
    color: rgb(var(--rb-on-surface, 22 29 32));
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
  }

  .rb-pill-active {
    background-color: #00666f;
    color: #ffffff;
    border-color: #00666f;
  }

  .rb-table-scroll {
    width: 100%;
    max-height: min(764px, calc(100dvh - 180px));
    overflow-y: scroll;
    overflow-x: hidden;
    scrollbar-gutter: stable;
    scrollbar-width: auto;
    scrollbar-color: rgb(var(--rb-outline, 79 98 100)) rgb(var(--rb-surface-container, 230 240 242));
    background-color: rgb(var(--rb-surface-container-lowest, 255 255 255));
  }

  .rb-table-scroll::-webkit-scrollbar {
    width: 12px;
  }

  .rb-table-scroll::-webkit-scrollbar-track {
    background-color: rgb(var(--rb-surface-container, 230 240 242));
    border-left: 1px solid rgb(var(--rb-outline-variant, 214 226 228));
  }

  .rb-table-scroll::-webkit-scrollbar-thumb {
    background-color: rgb(var(--rb-outline, 79 98 100));
    border-radius: 6px;
    border: 2px solid rgb(var(--rb-surface-container, 230 240 242));
  }

  .rb-table-scroll::-webkit-scrollbar-thumb:hover {
    background-color: rgb(var(--rb-primary, 0 102 111));
  }

  .rb-table-head {
    position: sticky;
    top: 0;
    z-index: 10;
    min-height: 44px;
    background-color: rgb(var(--rb-surface-container-low, 238 246 248));
    border-bottom: 2px solid rgb(var(--rb-outline-variant, 189 201 202));
  }

  .rb-table-grid {
    display: none;
    grid-template-columns: minmax(0, 1.55fr) minmax(0, 0.65fr) minmax(0, 1.25fr) minmax(0, 0.9fr) minmax(0, 0.95fr) minmax(0, 1.05fr) minmax(0, 1.6fr);
    gap: 8px;
    align-items: center;
    padding: 4px 12px;
    box-sizing: border-box;
    min-width: 0;
  }

  @media (min-width: 768px) {
    .rb-table-grid {
      display: grid;
    }
  }

  .rb-table-row {
    min-height: 48px;
    border-bottom: 1px solid rgb(var(--rb-outline-variant, 227 236 238) / 0.45);
    cursor: pointer;
    transition: background-color 120ms ease;
  }

  .rb-table-row:nth-of-type(even) {
    background-color: rgb(var(--rb-zebra, 248 251 253));
  }

  .rb-table-row:hover {
    background-color: rgb(var(--rb-surface-container, 243 250 254));
  }

  .rb-cell {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .rb-sort-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: rgb(var(--rb-on-surface, 22 29 32));
    background: transparent;
    border: none;
    padding: 4px 0;
    cursor: pointer;
    text-align: left;
  }

  .rb-sort-btn:hover {
    color: rgb(var(--rb-primary, 0 102 111));
  }

  .rb-skeleton {
    background-color: rgb(var(--rb-surface-container-high, 226 236 239));
    border-radius: 8px;
  }

  @media (prefers-reduced-motion: reduce) {
    * {
      transition: none !important;
      animation: none !important;
    }
  }
`;
