import * as Speech from 'expo-speech';

/**
 * Speaks callouts with the device's built-in text-to-speech voice (the same
 * offline system voice used by accessibility features; no AI service).
 *
 * Pace notes are time-critical, so the queue is short: hazards jump the
 * queue and anything that has waited too long is dropped rather than read
 * out late.
 */
type Item = { text: string; priority: boolean; queuedAt: number };

const MAX_WAIT_MS = 2500;
let queue: Item[] = [];
let speaking = false;
let rate = 1.05;
let muted = false;

export const speech = {
  configure(opts: { rate?: number; muted?: boolean }) {
    if (opts.rate !== undefined) rate = opts.rate;
    if (opts.muted !== undefined) muted = opts.muted;
    if (muted) this.stop();
  },

  say(text: string, priority = false) {
    if (muted) return;
    const item = { text, priority, queuedAt: Date.now() };
    if (priority) queue.unshift(item);
    else queue.push(item);
    if (queue.length > 3) queue = queue.slice(0, 3);
    pump();
  },

  stop() {
    queue = [];
    speaking = false;
    try {
      Speech.stop();
    } catch {
      // Speech is unavailable (e.g. some web browsers); nothing to stop.
    }
  },
};

function pump() {
  if (speaking) return;
  const now = Date.now();
  queue = queue.filter((q) => now - q.queuedAt < MAX_WAIT_MS);
  const next = queue.shift();
  if (!next) return;
  speaking = true;
  const done = () => {
    speaking = false;
    pump();
  };
  try {
    Speech.speak(next.text, { rate, pitch: 1.0, onDone: done, onStopped: done, onError: done });
  } catch {
    done();
  }
}
