// One place for everything the interface shows. The core is the source of truth: this only mirrors what it sends.
// Pages watch the parts they use, and only those parts cause them to redraw.

const ACTIVITY_KEPT = 300; // Follows, gifts and shares shown on Alerts > Activity.
export const CHAT_KEPT = 500;
export const NOTICES_KEPT = 50;
const STACK_LINES = 50; // A gift stacks on the same viewer's same gift among this many recent lines,
const STACK_MS = 60_000; // sent within this long.

/**
 * Chat with one line added. A viewer's gift stacks on their last one of the same gift, which moves down to it:
 * a TikTok combo's ticks give its count so far, and separate gifts add up. `base` is what came before the combo.
 */
export function addChat(chat, line) {
  let list = chat;
  let next = line;
  if (line && line.kind === 'gift' && line.key && !line.message) { // A gift with a message (a Super Chat) stands alone.
    for (let i = chat.length - 1; i >= Math.max(0, chat.length - STACK_LINES); i -= 1) {
      const prev = chat[i];
      if (prev.kind !== 'gift' || prev.key !== line.key || prev.gift !== line.gift || prev.platform !== line.platform || prev.message) continue;
      if (!(Math.abs((line.at || 0) - (prev.at || 0)) <= STACK_MS)) break;
      const base = prev.streaking ? (prev.base || { count: 0, diamonds: 0 }) : { count: prev.count || 0, diamonds: prev.diamonds || 0 };
      next = { ...line, base, count: base.count + (line.count || 0), diamonds: base.diamonds + (line.diamonds || 0) };
      list = [...chat.slice(0, i), ...chat.slice(i + 1)];
      break;
    }
  }
  return list.length >= CHAT_KEPT ? [...list.slice(-(CHAT_KEPT - 1)), next] : [...list, next];
}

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
        state.chat = addChat(state.chat, message.d);
        notify(['chat']);
        break;
      case 'activity':
        state.activity = [...(state.activity || []), message.d].slice(-ACTIVITY_KEPT);
        notify(['activity']);
        break;
      case 'chat_history':
        state.chat = (Array.isArray(message.d) ? message.d : []).reduce(addChat, []);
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
