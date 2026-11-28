/**
 * Tiny ringtones generated with the Web Audio API (no audio files needed).
 * Each function starts the tone and returns a `stop()` function.
 */

const createContext = () => {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  try {
    return new AudioContextClass();
  } catch {
    return null;
  }
};

const playBurst = (ctx, frequencies, startAt, duration, volume) => {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, startAt);
  gain.gain.linearRampToValueAtTime(volume, startAt + 0.02);
  gain.gain.setValueAtTime(volume, startAt + duration - 0.05);
  gain.gain.linearRampToValueAtTime(0, startAt + duration);
  gain.connect(ctx.destination);
  frequencies.forEach((frequency) => {
    const oscillator = ctx.createOscillator();
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration);
  });
};

const repeatPattern = (pattern, periodMs) => {
  const ctx = createContext();
  if (!ctx) return () => {};
  ctx.resume?.().catch(() => {});

  const schedule = () => {
    const now = ctx.currentTime;
    pattern.forEach(({ offset, duration, frequencies, volume = 0.08 }) =>
      playBurst(ctx, frequencies, now + offset, duration, volume),
    );
  };
  schedule();
  const timer = setInterval(schedule, periodMs);

  return () => {
    clearInterval(timer);
    ctx.close().catch(() => {});
  };
};

/** Incoming call: two short rings, repeating. */
export const playIncomingRingtone = () =>
  repeatPattern(
    [
      { offset: 0, duration: 0.4, frequencies: [880, 1320], volume: 0.06 },
      { offset: 0.55, duration: 0.4, frequencies: [880, 1320], volume: 0.06 },
    ],
    2500,
  );

/** Outgoing call: classic ringback tone while waiting for an answer. */
export const playRingbackTone = () =>
  repeatPattern([{ offset: 0, duration: 1.5, frequencies: [440, 480], volume: 0.04 }], 4000);
