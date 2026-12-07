const SOUND_PREF_KEY = 'digisolia_pos_sound_enabled';

let audioCtx: AudioContext | null = null;
let unlocked = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx) return audioCtx;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  audioCtx = new Ctx();
  return audioCtx;
}

function withRunningAudioContext(fn: (ctx: AudioContext) => void): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          try {
            fn(ctx);
          } catch {
            // ignore playback error
          }
        })
        .catch(() => {});
    } else {
      fn(ctx);
    }
  } catch {
    // Ignore audio errors on restricted environments
  }
}

/**
 * Unlocks Web Audio on iOS Safari and Android Chrome during a direct user gesture
 * (tap/click) so subsequent asynchronous camera scan detections can emit a beep.
 */
export function unlockPosAudio(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (!unlocked) {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start(0);
      unlocked = true;
    }
  } catch {
    // ignore unlock errors
  }
}

export function isPosSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_PREF_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setPosSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function playAddToCartBeep(): void {
  if (!isPosSoundEnabled()) return;
  withRunningAudioContext((ctx) => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, now); // C6 crisp POS tone
    osc.frequency.setValueAtTime(1318.5, now + 0.045); // E6 bright confirmation

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.125);
  });
}

/**
 * Crisp hardware-scanner style beep played on every barcode scan detection.
 * - 'success': bright single scanner laser beep (2150 Hz)
 * - 'alert': short double low tone when scanned code is unknown or out of stock
 */
export function playScanBeep(variant: 'success' | 'alert' = 'success'): void {
  if (!isPosSoundEnabled()) return;
  withRunningAudioContext((ctx) => {
    const now = ctx.currentTime;

    if (variant === 'success') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(2150, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.008);
      gain.gain.setValueAtTime(0.22, now + 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    // Alert double-tone for unmatched / out-of-stock scan
    const playTone = (startAt: number, freq: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startAt);

      gain.gain.setValueAtTime(0.001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startAt);
      osc.stop(startAt + duration + 0.005);
    };

    playTone(now, 560, 0.075);
    playTone(now + 0.095, 420, 0.09);
  });
}
