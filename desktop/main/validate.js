'use strict';
// Every message from the renderer is checked here before anything acts on it.

const NAME = /^[a-z][a-z0-9_]{0,59}$/;
const MAX_JSON = 64 * 1024;
const PREF_KEYS = new Set(['keywords', 'notes', 'checklist', 'chat_filter', 'setup_seen', 'dashboard_hidden', 'recent', 'look', 'theme', 'glass_strength',
  'nav', 'home_cards', 'advanced']); // The sidebar, Home's cards and advanced settings (renderer/js/nav.js, pages/home.js).

class InvalidMessage extends Error {}

function plain(value, depth = 0) {
  if (depth > 6) return false;
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
    return typeof value !== 'number' || Number.isFinite(value);
  }
  if (Array.isArray(value)) return value.length <= 500 && value.every((v) => plain(v, depth + 1));
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const keys = Object.keys(value);
    return keys.length <= 500 && keys.every((k) => k !== '__proto__' && plain(value[k], depth + 1));
  }
  return false;
}

function json(value, what) {
  if (!plain(value)) throw new InvalidMessage(`${what} must be plain data`);
  if (JSON.stringify(value).length > MAX_JSON) throw new InvalidMessage(`${what} is too large`);
  return value;
}

function name(value, what = 'name') {
  if (typeof value !== 'string' || !NAME.test(value)) throw new InvalidMessage(`bad ${what}`);
  return value;
}

/** {name, args} for a command or call. */
function request(message) {
  if (!message || typeof message !== 'object') throw new InvalidMessage('bad request');
  const args = message.args === undefined ? {} : message.args;
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new InvalidMessage('args must be an object');
  return { name: name(message.name), args: json(args, 'args') };
}

function settingsChange(message) {
  if (!message || typeof message !== 'object') throw new InvalidMessage('bad settings');
  const values = json(message.values, 'values');
  if (values === null || typeof values !== 'object' || Array.isArray(values)) throw new InvalidMessage('bad settings');
  for (const key of Object.keys(values)) name(key, 'setting');
  if (!Object.keys(values).length) throw new InvalidMessage('no settings');
  return { values };
}

function text(value, max = 4000) {
  if (typeof value !== 'string' || value.length > max) throw new InvalidMessage('bad text');
  return value;
}

function pref(key, value) {
  if (!PREF_KEYS.has(key)) throw new InvalidMessage('unknown preference');
  return json(value, 'preference');
}

function prefKey(key) {
  if (!PREF_KEYS.has(key)) throw new InvalidMessage('unknown preference');
  return key;
}

module.exports = { InvalidMessage, request, settingsChange, text, pref, prefKey, plain, PREF_KEYS };
