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

export type NotificationChimeKind = 'INFO' | 'SUCCESS' | 'URGENT' | 'ROOM' | 'CHAT';

interface ChimeStrikeSpec {
  offset: number;
  freq: number;
  harmonic: number;
  peakGain: number;
  duration: number;
}

const CHIME_PROFILES: Record<NotificationChimeKind, ChimeStrikeSpec[]> = {
  URGENT: [
    { offset: 0, freq: 987.77, harmonic: 1975.54, peakGain: 0.28, duration: 0.42 },
    { offset: 0.14, freq: 1318.51, harmonic: 2637.02, peakGain: 0.3, duration: 0.5 },
  ],
  SUCCESS: [
    { offset: 0, freq: 880, harmonic: 1760, peakGain: 0.26, duration: 0.4 },
    { offset: 0.13, freq: 1174.66, harmonic: 2349.32, peakGain: 0.28, duration: 0.48 },
  ],
  ROOM: [
    { offset: 0, freq: 783.99, harmonic: 1567.98, peakGain: 0.25, duration: 0.38 },
    { offset: 0.13, freq: 1046.5, harmonic: 2093, peakGain: 0.27, duration: 0.46 },
  ],
  CHAT: [
    { offset: 0, freq: 1046.5, harmonic: 2093, peakGain: 0.22, duration: 0.32 },
    { offset: 0.12, freq: 1318.51, harmonic: 2637.02, peakGain: 0.24, duration: 0.4 },
  ],
  INFO: [
    { offset: 0, freq: 880, harmonic: 1760, peakGain: 0.22, duration: 0.34 },
    { offset: 0.13, freq: 1046.5, harmonic: 2093, peakGain: 0.24, duration: 0.42 },
  ],
};

function triggerChimeStrike(ctx: AudioContext, startTime: number, spec: ChimeStrikeSpec): void {
  const partials = [
    { frequency: spec.freq, gain: spec.peakGain, decay: spec.duration },
    {
      frequency: spec.harmonic,
      gain: Number((spec.peakGain * 0.4).toFixed(3)),
      decay: spec.duration * 0.5,
    },
  ];
  for (const part of partials) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(part.frequency, startTime);
    gain.gain.setValueAtTime(part.gain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + part.decay);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + part.decay);
  }
}

/**
 * Émet une sonnerie de notification claire et audible (double tintement harmonique).
 */
export function playNotificationChime(kind: NotificationChimeKind = 'INFO'): boolean {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return false;
    const now = ctx.currentTime;
    const strikes = CHIME_PROFILES[kind] || CHIME_PROFILES.INFO;
    for (const strike of strikes) {
      triggerChimeStrike(ctx, now + strike.offset, strike);
    }
    return true;
  } catch {
    return false;
  }
}
