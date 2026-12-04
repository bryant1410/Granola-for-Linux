'use strict';
// node --test tests/
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const nub = require('../app-shim/nub-drag.js');

const WL = { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0', XDG_SESSION_TYPE: 'wayland' };

function fakeWindow(title) {
  const wc = new EventEmitter();
  wc.css = [];
  wc.insertCSS = async (css) => { wc.css.push(css); return 'key'; };
  return { getTitle: () => title, webContents: wc };
}

test('native Wayland is detected only when X11 is not in use', () => {
  assert.equal(nub.isNativeWayland(['granola', '--ozone-platform-hint=auto'], WL), true);
  assert.equal(nub.isNativeWayland(['granola', '--ozone-platform=wayland'], WL), true);
  assert.equal(nub.isNativeWayland(['granola', '--ozone-platform=x11'], WL), false);
  assert.equal(nub.isNativeWayland(['granola'], { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }), false);
  assert.equal(nub.isNativeWayland(['granola'], {}), false);
});

test('the drag region and the X11 drag addon are never both active', () => {
  const argvs = [[], ['--ozone-platform=x11'], ['--ozone-platform=wayland'], ['--ozone-platform-hint=auto']];
  const envs = [{}, { DISPLAY: ':0' }, { WAYLAND_DISPLAY: 'w' }, WL, { DISPLAY: ':0', XDG_SESSION_TYPE: 'wayland' }];
  for (const argv of argvs) for (const env of envs) {
    assert.ok(!(nub.isX11(argv, env) && nub.isNativeWayland(argv, env)), JSON.stringify({ argv, env }));
  }
});

test('the X11 test matches the drag addon wrapper in granola-linux.sh', () => {
  const sh = fs.readFileSync(path.join(__dirname, '..', 'granola-linux.sh'), 'utf8');
  assert.match(sh, /useNative = fs\.existsSync\(bin\) && \(process\.argv\.includes\('--ozone-platform=x11'\) \|\|\n\s+\(!process\.env\.WAYLAND_DISPLAY && !!process\.env\.DISPLAY &&\n\s+process\.env\.XDG_SESSION_TYPE !== 'wayland'\)\)/);
});

test('on native Wayland only the Nub window gets the drag region, on every page load', async () => {
  const app = new EventEmitter();
  assert.equal(nub.install(app, { argv: ['granola'], env: WL }), true);
  const nubWin = fakeWindow('Nub');
  const other = fakeWindow('Granola');
  app.emit('browser-window-created', {}, nubWin);
  app.emit('browser-window-created', {}, other);
  nubWin.webContents.emit('dom-ready');
  other.webContents.emit('dom-ready');
  nubWin.webContents.emit('dom-ready');
  await new Promise(setImmediate);
  assert.deepEqual(nubWin.webContents.css, [nub.CSS, nub.CSS]);
  assert.deepEqual(other.webContents.css, []);
});

test('under X11 nothing is installed', () => {
  const app = new EventEmitter();
  assert.equal(nub.install(app, { argv: ['granola', '--ozone-platform=x11'], env: WL }), false);
  assert.equal(app.listenerCount('browser-window-created'), 0);
});

test('the CSS makes the body draggable and keeps controls clickable', () => {
  assert.match(nub.CSS, /body \{ -webkit-app-region: drag; \}/);
  for (const sel of ['button', 'input', 'textarea', '[role="button"]', '[data-nub-resize]', '.no-drag']) {
    assert.ok(nub.CSS.includes(sel), sel);
  }
  assert.match(nub.CSS, /\{\s*-webkit-app-region: no-drag;\s*\}/);
});
