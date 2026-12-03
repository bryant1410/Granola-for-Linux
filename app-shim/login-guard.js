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
// login-complete link uses it. If the auth URL carried a sign_in_click_id, the
// link must carry the same signInClickId.
//
// Deep links reach Granola's main process three ways, all guarded here:
//   - process.argv at startup: no sign-in can be pending yet, so every
//     login-complete argument is removed before Granola's main module loads
//   - the 'second-instance' event (how xdg-open delivers links on Linux)
//   - the 'open-url' event (macOS only, guarded anyway)
// Granola's setAsDefaultProtocolClient only registers the scheme; links it
// brings in arrive through the two events above.
//
// Any granola:/granola-dev: argument that looks like login-complete in some
// other spelling (case, slashes, percent-encoding, extra path) is dropped
// outright: only the canonical form can pass, and only with a pending sign-in.

const AUTH_ORIGIN = 'https://api.granola.ai';
const AUTH_PATH = '/v1/auth';
const PENDING_MS = 10 * 60 * 1000;
const SCHEMES = ['granola:', 'granola-dev:'];

function parse(str) {
  try { return new URL(str); } catch { return null; }
}

function decodeAll(str) {
  let s = str;
  for (let i = 0; i < 5; i++) {
    let next;
    try { next = decodeURIComponent(s); } catch { break; }
    if (next === s) break;
    s = next;
  }
  return s;
}

// True for anything Granola might read as a login-complete link, however it
// is spelled: a granola:/granola-dev: scheme (any case, possibly
// percent-encoded) whose host or path, slashes stripped, starts with
// "login-complete".
function looksLikeLoginComplete(str) {
  const s = decodeAll(String(str)).trim().toLowerCase();
  const scheme = SCHEMES.find((p) => s.startsWith(p));
  if (!scheme) return false;
  return s.slice(scheme.length).replace(/^[/\\]+/, '').startsWith('login-complete');
}

// The one spelling the guard lets through: granola://login-complete[/][?...]
function canonicalLoginComplete(str) {
  const url = parse(str);
  if (!url || !SCHEMES.includes(url.protocol)) return null;
  if (!String(str).startsWith(url.protocol + '//login-complete')) return null;
  if (url.hostname !== 'login-complete' || !['', '/'].includes(url.pathname)) return null;
  return url;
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
      if (!url || url.origin !== AUTH_ORIGIN || url.pathname !== AUTH_PATH) return;
      prune();
      pending.push({ id: url.searchParams.get('sign_in_click_id') || null, at: now() });
      log('sign-in started, accepting login-complete for 10 minutes');
    },

    // True if `str` must not reach Granola: a login-complete link in a
    // non-canonical spelling, or one with no pending sign-in for it. A link
    // that passes uses up its pending sign-in.
    reject(str) {
      if (!looksLikeLoginComplete(str)) return false;
      const url = canonicalLoginComplete(str);
      if (!url) {
        log('ignored a login-complete link in a non-canonical form');
        return true;
      }
      prune();
      const id = url.searchParams.get('signInClickId') || null;
      // A sign-in with an id needs that exact id; one without (the app never
      // set it) takes any link.
      const i = pending.findIndex((p) => p.id === null || p.id === id);
      if (i === -1) {
        log('ignored a granola://login-complete link: no sign-in started from this app is pending for it');
        return true;
      }
      pending.splice(i, 1);
      return false;
    },

    get pendingCount() { prune(); return pending.length; },
  };
}

function stripArgv(argv, drop) {
  for (let i = argv.length - 1; i >= 0; i--) {
    if (drop(String(argv[i]))) argv.splice(i, 1);
  }
}

// Hook the guard into Electron. Call it before Granola's main module loads.
function install(electron, opts = {}) {
  const { app, shell } = electron;
  const guard = createGuard({ log: (m) => console.log('granola-linux: ' + m), ...opts });
  const argv = opts.argv || process.argv;

  // Cold start: nothing can be pending, so drop every login-complete argument.
  stripArgv(argv, looksLikeLoginComplete);

  const openExternal = shell.openExternal.bind(shell);
  shell.openExternal = (url, ...rest) => {
    guard.noteExternalOpen(String(url));
    return openExternal(url, ...rest);
  };

  // Runs before Granola's own listener and edits the argv it will read.
  app.prependListener('second-instance', (_event, args) => {
    if (Array.isArray(args)) stripArgv(args, (a) => guard.reject(a));
  });

  // open-url passes the URL as a string, which a listener cannot edit, so
  // wrap every open-url listener registered from here on (Granola's included).
  const wrapped = new WeakMap();
  const wrap = (fn) => {
    if (!wrapped.has(fn)) {
      wrapped.set(fn, function (event, url, ...rest) {
        if (guard.reject(String(url))) { event?.preventDefault?.(); return undefined; }
        return fn.call(this, event, url, ...rest);
      });
    }
    return wrapped.get(fn);
  };
  for (const method of ['on', 'addListener', 'once', 'prependListener', 'prependOnceListener']) {
    const orig = app[method].bind(app);
    app[method] = (name, fn) => orig(name, name === 'open-url' && typeof fn === 'function' ? wrap(fn) : fn);
  }
  for (const method of ['off', 'removeListener']) {
    const orig = app[method].bind(app);
    app[method] = (name, fn) => orig(name, name === 'open-url' && wrapped.has(fn) ? wrapped.get(fn) : fn);
  }
  return guard;
}

module.exports = { createGuard, install, looksLikeLoginComplete, canonicalLoginComplete, PENDING_MS };
