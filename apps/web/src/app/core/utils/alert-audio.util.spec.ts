import {
  getSharedAudioContext,
  playNotificationChime,
  resetSharedAudioContextForTest,
} from './alert-audio.util';

describe('alert-audio.util — BUG-046 (réutilisation d’un unique AudioContext)', () => {
  let ctorCalls: number;
  let resumeCalls: number;
  let originalWindow: any;

  beforeEach(() => {
    resetSharedAudioContextForTest();
    ctorCalls = 0;
    resumeCalls = 0;
    originalWindow = (global as any).window;

    class FakeAudioContext {
      state: AudioContextState = 'running';
      currentTime = 0;
      destination = {};
      constructor() {
        ctorCalls += 1;
      }
      resume = jest.fn(async () => {
        resumeCalls += 1;
        this.state = 'running';
      });
      createOscillator = jest.fn(() => ({
        type: 'sine',
        frequency: { setValueAtTime: jest.fn() },
        connect: jest.fn(),
        start: jest.fn(),
        stop: jest.fn(),
      }));
      createGain = jest.fn(() => ({
        gain: {
          setValueAtTime: jest.fn(),
          exponentialRampToValueAtTime: jest.fn(),
        },
        connect: jest.fn(),
      }));
    }

    (global as any).window = { AudioContext: FakeAudioContext };
  });

  afterEach(() => {
    resetSharedAudioContextForTest();
    (global as any).window = originalWindow;
  });

  it('crée un seul AudioContext sur 10 alertes sonores consécutives', () => {
    const instances: Array<AudioContext | null> = [];
    for (let i = 0; i < 10; i++) {
      instances.push(getSharedAudioContext());
    }

    expect(ctorCalls).toBe(1);
    expect(instances[0]).not.toBeNull();
    for (const ctx of instances) {
      expect(ctx).toBe(instances[0]);
    }
  });

  it('reprend automatiquement un AudioContext suspendu sans en créer un nouveau', () => {
    const ctx = getSharedAudioContext() as any;
    expect(ctorCalls).toBe(1);
    ctx.state = 'suspended';

    const ctx2 = getSharedAudioContext();
    expect(ctx2).toBe(ctx);
    expect(ctorCalls).toBe(1);
    expect(resumeCalls).toBe(1);
  });

  it('émet une sonnerie harmonique distincte pour chaque type de notification', () => {
    const ok = playNotificationChime('URGENT');
    expect(ok).toBe(true);
    const ctx = getSharedAudioContext() as any;
    expect(ctx.createOscillator).toHaveBeenCalledTimes(4);
    expect(ctx.createGain).toHaveBeenCalledTimes(4);
  });
});
