import {
  formatRapportsFcfaSimple,
  formatRapportsOccupancyVariationPhrase,
  formatRapportsVariationPhrase,
} from '@residence-blue/shared';

export function formatRapportsFcfa(amount: number | undefined | null): string {
  return formatRapportsFcfaSimple(amount);
}

export function formatRapportsDeltaPhrase(deltaPercent: number): string {
  return formatRapportsVariationPhrase(deltaPercent);
}

export function formatRapportsOccupancyDeltaPhrase(deltaPoints: number): string {
  return formatRapportsOccupancyVariationPhrase(deltaPoints);
}
