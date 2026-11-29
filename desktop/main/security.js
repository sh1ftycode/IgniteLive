'use strict';
// Where the app may send people, and what a window may load. The renderer never supplies an address: it names one.

const path = require('node:path');
const { pathToFileURL } = require('node:url');

// TikTok's page for checking LIVE access (eligibility, or the status of an application). Opened in the browser only.
const TIKTOK_ACCESS_URL =
  'https://tiktok.com/falcon/live_g/live_access_pc_apply/result/index.html?id=GL6399433079641606942&lang=en-US';

const EXTERNAL = Object.freeze({ tiktok_access: TIKTOK_ACCESS_URL });

function externalUrl(key) {
  return Object.prototype.hasOwnProperty.call(EXTERNAL, key) ? EXTERNAL[key] : null;
}

/** An http(s) address that is fit to hand to the system browser: no credentials, no other schemes. */
function isOpenableUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) return false;
  return !url.username && !url.password;
}

function isLoopback(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
}

/** True only for pages of the app itself (files inside the renderer folder). */
function isAppUrl(value, rendererDir) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'file:') return false;
    const root = pathToFileURL(path.resolve(rendererDir) + path.sep).href;
    return url.href.startsWith(root);
  } catch {
    return false;
  }
}

// What the renderer's pages may load. Overlay previews are frames from this PC's own overlay server, on any port.
function contentSecurityPolicy() {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // Pages set sizes and colours through style attributes.
    "img-src 'self' data: ignite-image:",
    "font-src 'self'",
    "media-src blob:", // Edge and TikTok voices: the core's MP3, played from a blob address (renderer/js/speech.js).
    "connect-src 'none'",
    'frame-src http://127.0.0.1:* http://localhost:*',
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ');
}

module.exports = { EXTERNAL, TIKTOK_ACCESS_URL, externalUrl, isOpenableUrl, isAppUrl, isLoopback, contentSecurityPolicy };
