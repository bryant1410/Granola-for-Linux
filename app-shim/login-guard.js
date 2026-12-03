'use strict';
// Granola's renderer only accepts a granola://login-complete link while it
// shows its /login-in-progress screen. Adding a second account can leave it on
// another screen, so the link from the browser is dropped and the app stays on
// the sign-in screen (upstream tirtha4/Granola-for-Linux#6). granola-linux.sh
// removes that route check from the renderer. This module puts a narrower
// check in its place, in the main process: a login-complete link is passed on
// only while a sign-in the app itself started is pending.
//
// A sign-in starts when the app opens Granola's auth URL in the browser
// (shell.openExternal). It stays pending for 10 minutes, or until one
// login-complete link uses it. On Linux deep links reach Granola only through
// the 'second-instance' event (xdg-open starts a second process), so links are
// filtered there. Any other web page or app that opens a granola://
// login-complete link while no sign-in is pending is ignored.

const AUTH_ORIGIN = 'https://api.granola.ai';
const AUTH_PATH = '/v1/auth';
const PENDING_MS = 10 * 60 * 1000;

function isAuthUrl(url) {
  return url.origin === AUTH_ORIGIN && url.pathname === AUTH_PATH;
}

function parse(str) {
  try { return new URL(str); } catch { return null; }
}

function isLoginComplete(url) {
  return (url.protocol === 'granola:' || url.protocol === 'granola-dev:') && url.hostname === 'login-complete';
}

// Granola reads the link's parameters from the query string.
function signInClickId(url) {
  return url.searchParams.get('signInClickId') || null;
}

function createGuard({ now = Date.now, pendingMs = PENDING_MS, log = () => {} } = {}) {
  let pending = []; // { id: string | null, at: number }

  function prune() {
    const t = now();
    pending = pending.filter((p) => t - p.at <= pendingMs);
  }

  return {
    // Called with every URL the app opens in the browser.
    noteExternalOpen(str) {
      const url = parse(str);
      if (!url || !isAuthUrl(url)) return;
      prune();
      pending.push({ id: url.searchParams.get('sign_in_click_id') || null, at: now() });
      log('sign-in started, accepting login-complete for 10 minutes');
    },

    // True if `str` is a login-complete link with no sign-in pending for it.
    // A link that matches uses up its pending sign-in.
    reject(str) {
      const url = parse(str);
      if (!url || !isLoginComplete(url)) return false;
      prune();
      const id = signInClickId(url);
      // When both sides carry a sign-in click id, they must match.
      const i = pending.findIndex((p) => p.id === null || id === null || p.id === id);
      if (i === -1) {
        log('ignored a granola://login-complete link: no sign-in started from this app is pending');
        return true;
      }
      pending.splice(i, 1);
      return false;
    },

    get pendingCount() { prune(); return pending.length; },
  };
}

// Hook the guard into Electron: record auth URLs the app opens, and strip
// rejected login-complete links from a second instance's argv before
// Granola's own 'second-instance' listener reads it.
function install(electron, opts = {}) {
  const { app, shell } = electron;
  const guard = createGuard({ log: (m) => console.log('granola-linux: ' + m), ...opts });

  const openExternal = shell.openExternal.bind(shell);
  shell.openExternal = (url, ...rest) => {
    guard.noteExternalOpen(String(url));
    return openExternal(url, ...rest);
  };

  app.prependListener('second-instance', (_event, argv) => {
    if (!Array.isArray(argv)) return;
    for (let i = argv.length - 1; i >= 0; i--) {
      if (guard.reject(String(argv[i]))) argv.splice(i, 1);
    }
  });
  return guard;
}

module.exports = { createGuard, install, PENDING_MS };
