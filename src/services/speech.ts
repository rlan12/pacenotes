import * as Speech from 'expo-speech';

import { beginCallouts, endCallouts } from './audioMode';

/**
 * Speaks callouts with the device's built-in text-to-speech voice (the same
 * offline system voice used by accessibility features; no AI service).
 *
 * Pace notes are time-critical, so the queue is short: hazards jump the
 * queue and anything that has waited too long is dropped rather than read
 * out late.
 *
 * While anything is being said, other apps' music is lowered (or paused, or
 * left alone) according to the user's setting; it comes back shortly after
 * the last callout in a burst, so chained calls don't make it pump.
 */
type Item = { text: string; priority: boolean; queuedAt: number };

const MAX_WAIT_MS = 2500;
/** Keep music lowered this long after a callout in case another follows. */
const RELEASE_MS = 700;

let queue: Item[] = [];
let speaking = false;
let rate = 1.05;
let volume = 1;
let muted = false;
/** Bumped by stop() so a callout that was waiting to start is dropped. */
let generation = 0;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;

export const speech = {
  configure(opts: { rate?: number; muted?: boolean; volume?: number }) {
    if (opts.rate !== undefined) rate = opts.rate;
    if (opts.volume !== undefined) volume = Math.max(0.05, Math.min(1, opts.volume));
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
    generation++;
    try {
      Speech.stop();
    } catch {
      // Speech is unavailable (e.g. some web browsers); nothing to stop.
    }
    scheduleRelease();
  },
};

function scheduleRelease() {
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    if (!speaking && queue.length === 0) void endCallouts();
  }, RELEASE_MS);
}

function pump() {
  if (speaking) return;
  const now = Date.now();
  queue = queue.filter((q) => now - q.queuedAt < MAX_WAIT_MS);
  const next = queue.shift();
  if (!next) {
    scheduleRelease();
    return;
  }
  speaking = true;
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  const gen = generation;
  const done = () => {
    if (gen !== generation) return;
    speaking = false;
    pump();
  };
  void beginCallouts().then(() => {
    if (gen !== generation) return;
    try {
      Speech.speak(next.text, { rate, volume, pitch: 1.0, onDone: done, onStopped: done, onError: done });
    } catch {
      done();
    }
  });
}
