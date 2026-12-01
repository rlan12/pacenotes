import { AppState } from 'react-native';
import type { StateStorage } from 'zustand/middleware';

/**
 * Wraps a key-value store so rapid changes are written once, shortly after
 * they stop, instead of on every change. Anything pending is written
 * immediately when the app goes to the background.
 */
export function throttledStorage(base: StateStorage, delayMs = 400): StateStorage {
  const pending = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    for (const [name, value] of pending) void base.setItem(name, value);
    pending.clear();
  };

  AppState.addEventListener('change', (state) => {
    if (state !== 'active') flush();
  });

  return {
    getItem: (name) => (pending.has(name) ? pending.get(name)! : base.getItem(name)),
    setItem: (name, value) => {
      pending.set(name, value);
      if (!timer) timer = setTimeout(flush, delayMs);
    },
    removeItem: (name) => {
      pending.delete(name);
      return base.removeItem(name);
    },
  };
}
