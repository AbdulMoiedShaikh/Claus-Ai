/**
 * Subtle synthesized macOS-style audio feedback for Claus AI voice interaction.
 * Uses Web Audio API directly so it works offline with zero external audio files.
 */

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === "suspended") {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(
  ctx: AudioContext,
  {
    freq,
    startTime,
    duration,
    volume = 0.12,
    type = "sine",
  }: {
    freq: number;
    startTime: number;
    duration: number;
    volume?: number;
    type?: OscillatorType;
  },
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);

  // Smooth attack and exponential decay so there are no harsh clicks
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

/** Crisp ascending Siri-like glass chime when activating the microphone. */
export function playMicStartSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, { freq: 523.25, startTime: now, duration: 0.13, volume: 0.11, type: "sine" });
  playTone(ctx, { freq: 1046.5, startTime: now, duration: 0.09, volume: 0.035, type: "triangle" });
  playTone(ctx, { freq: 783.99, startTime: now + 0.075, duration: 0.19, volume: 0.12, type: "sine" });
  playTone(ctx, { freq: 1567.98, startTime: now + 0.075, duration: 0.12, volume: 0.03, type: "triangle" });
}

/** Soft descending chime when stopping or cancelling listening. */
export function playMicStopSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, { freq: 659.25, startTime: now, duration: 0.11, volume: 0.09, type: "sine" });
  playTone(ctx, { freq: 440, startTime: now + 0.065, duration: 0.15, volume: 0.09, type: "sine" });
}

/** Subtle sparkling confirmation pop right before auto-sending a recognized voice command. */
export function playMicRecognizedSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, { freq: 880, startTime: now, duration: 0.08, volume: 0.085, type: "sine" });
  playTone(ctx, { freq: 1174.66, startTime: now + 0.055, duration: 0.13, volume: 0.085, type: "sine" });
}

/** Muted low double-blip when microphone capture errors or detects no speech. */
export function playMicErrorSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, { freq: 293.66, startTime: now, duration: 0.09, volume: 0.09, type: "triangle" });
  playTone(ctx, { freq: 233.08, startTime: now + 0.11, duration: 0.14, volume: 0.08, type: "triangle" });
}
