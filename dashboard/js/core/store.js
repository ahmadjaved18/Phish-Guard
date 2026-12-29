// Tiny pub/sub store for cross-component state (settings, system, connectivity, theme).
const state = {};
const subs = new Map();

export const store = {
  get(key) {
    return state[key];
  },
  set(key, value) {
    state[key] = value;
    const list = subs.get(key);
    if (list) for (const fn of [...list]) {
      try {
        fn(value);
      } catch (err) {
        console.error('store subscriber failed', key, err);
      }
    }
  },
  subscribe(key, fn) {
    if (!subs.has(key)) subs.set(key, new Set());
    subs.get(key).add(fn);
    return () => subs.get(key)?.delete(fn);
  },
};
