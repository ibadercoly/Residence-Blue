/**
 * BUG-046 : gestionnaire audio singleton réutilisant un seul AudioContext partagé
 * pour toutes les alertes sonores de l'application (Chambres, Cloche, Cuisine)
 * afin d'éviter toute fuite de ressources navigateur (limite Chrome ~6 AudioContext).
 */
let sharedAudioContext: AudioContext | null = null;

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === 'suspended' && typeof sharedAudioContext.resume === 'function') {
    void sharedAudioContext.resume().catch(() => undefined);
  }
  return sharedAudioContext;
}

/** Réinitialise l'instance partagée (réservé aux tests unitaires). */
export function resetSharedAudioContextForTest(): void {
  sharedAudioContext = null;
}
