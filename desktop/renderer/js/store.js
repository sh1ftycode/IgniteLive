// One place for everything the interface shows. The core is the source of truth: this only mirrors what it sends.
// Pages watch the parts they use, and only those parts cause them to redraw.

const ACTIVITY_KEPT = 300; // Follows, gifts and shares shown on Alerts > Activity.
export const CHAT_KEPT = 500;
export const NOTICES_KEPT = 50;

export function createStore() {
  const state = {
    ready: false, // Have we ever received the full state?
    backend: 'starting', // starting | ready | reconnecting | restarting | failed
    updatedAt: 0,
    chat: [],
    notices: [],
    categories: [],
    signIn: null,
    keyLink: null,
  };
  const watchers = new Set();
  let scheduled = false;
  let changed = new Set();

  function notify(keys) {
    for (const key of keys) changed.add(key);
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      const keysNow = changed;
      changed = new Set();
      for (const watcher of [...watchers]) {
        if (watcher.keys === '*' || watcher.keys.some((k) => keysNow.has(k))) watcher.fn(state, keysNow);
      }
    });
  }

  /**
   * Sets `key` and says whether it really changed. The core resends the whole state when any part of it changes, so
   * without this every page would redraw for values that are the same as before.
   */
  function set(key, value) {
    if (key in state && same(state[key], value)) return false;
    state[key] = value;
    return true;
  }

  function apply(message) {
    switch (message.t) {
      case 'state': {
        const keys = Object.keys(message.d).filter((key) => set(key, message.d[key]));
        const first = !state.ready;
        state.ready = true;
        state.updatedAt = Date.now();
        notify(first ? [...keys, 'ready', 'updatedAt'] : [...keys, 'updatedAt']);
        break;
      }
      case 'patch':
        if (!set(message.k, message.d)) break;
        state.updatedAt = Date.now();
        notify([message.k]);
        break;
      case 'chat':
        state.chat = state.chat.length >= CHAT_KEPT ? [...state.chat.slice(-(CHAT_KEPT - 1)), message.d] : [...state.chat, message.d];
        notify(['chat']);
        break;
      case 'activity':
        state.activity = [...(state.activity || []), message.d].slice(-ACTIVITY_KEPT);
        notify(['activity']);
        break;
      case 'chat_history':
        state.chat = message.d.slice(-CHAT_KEPT);
        notify(['chat']);
        break;
      case 'notice':
        state.notices = [{ ...message.d, at: Date.now() }, ...state.notices].slice(0, NOTICES_KEPT);
        notify(['notices']);
        break;
      case 'categories':
        state.categories = message.d;
        notify(['categories']);
        break;
      case 'sign_in':
        state.signIn = message.d;
        notify(['signIn']);
        break;
      case 'link':
        state.keyLink = message.d;
        notify(['keyLink']);
        break;
      case 'backend':
        state.backend = message.d.state;
        notify(['backend']);
        break;
      default:
        break;
    }
  }

  return {
    state,
    apply,
    /** Calls `fn(state, changedKeys)` when any of `keys` (or anything, with '*') changes. Returns the unsubscribe. */
    watch(keys, fn) {
      const watcher = { keys, fn };
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
  };
}

/** The same data, compared by value (the core sends plain JSON). */
function same(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}
