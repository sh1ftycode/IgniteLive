'use strict';
// Hyprland tiles every new window and has no "always on top", so the chat pop-out would open as a tiled window that
// other windows cover. Here Ignite asks Hyprland itself to float it, at its size, pinned on every workspace.

const { execFile } = require('node:child_process');

const TITLE = 'Ignite Chat'; // The pop-out's title (main.js and popout.html).

function running(env = process.env, platform = process.platform) {
  return platform === 'linux' && !!env.HYPRLAND_INSTANCE_SIGNATURE;
}

/** On Hyprland with XWayland running, and no platform chosen on the command line. */
function preferX11(env, argv, platform = process.platform) {
  return running(env, platform) && !!env.DISPLAY && !argv.some((arg) => arg.startsWith('--ozone-platform'));
}

/** Runs hyprctl and resolves to its output, or null when it fails (no hyprctl, or Hyprland refused). */
function hyprctl(args) {
  return new Promise((resolve) => {
    execFile('hyprctl', args, { timeout: 2000 }, (error, stdout) => resolve(error ? null : String(stdout).trim()));
  });
}

/** Hyprland 0.57 and later: a window rule, so the pop-out floats from its first frame. Rules of the same name replace each other. */
function ruleScript({ width, height }) {
  return `hl.window_rule({ name = "ignite-chat-popout", match = { initial_title = "^${TITLE}$" }, `
    + `float = true, pin = true, size = "${Math.round(width)} ${Math.round(height)}" })`;
}

/** Older Hyprland: the same, done to the open window by its address. */
function legacyBatch(address, { width, height }) {
  const target = `address:${address}`;
  return `dispatch setfloating ${target} ; dispatch resizewindowpixel exact ${Math.round(width)} ${Math.round(height)},${target} ; `
    + `dispatch centerwindow ; dispatch pin ${target}`;
}

/**
 * Call before the pop-out is shown. Resolves to a function to call once it is shown (it finishes the job on older
 * Hyprland). Outside Hyprland both do nothing.
 */
async function preparePopout(size) {
  if (!running()) return async () => {};
  if ((await hyprctl(['eval', ruleScript(size)])) === 'ok') return async () => {};
  return async () => {
    for (let i = 0; i < 20; i += 1) {
      let clients = [];
      try {
        clients = JSON.parse((await hyprctl(['-j', 'clients'])) || '[]');
      } catch {
        /* an answer we cannot read: try again */
      }
      const own = Array.isArray(clients) && clients.find((c) => c && c.pid === process.pid && c.title === TITLE);
      if (own) {
        if (!own.floating) await hyprctl(['--batch', legacyBatch(own.address, size)]);
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  };
}

module.exports = { preferX11, preparePopout };
