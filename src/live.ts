import { useSyncExternalStore } from "react";

/**
 * Tiny stores for values that change on every mouse move (cursor position, hovered company).
 * Keeping them out of App state means only the few components that read them re-render,
 * instead of the whole app and every list row.
 */
export function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (v: T) => { if (v === value) return; value = v; listeners.forEach((l) => l()); },
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}
export type Store<T> = ReturnType<typeof createStore<T>>;

/** Re-renders only when the selected slice changes (e.g. "is this row hovered"). */
export function useStore<T, S>(store: Store<T>, select: (v: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

export const hoverStore = createStore<string | null>(null);
export const cursorStore = createStore<[number, number] | null>(null);
