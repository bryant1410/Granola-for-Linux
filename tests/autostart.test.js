'use strict';
// node --test tests/
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const autostart = require('../app-shim/autostart.js');

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'granola-autostart-'));
  const install = path.join(root, 'my apps', 'granola');
  fs.mkdirSync(install, { recursive: true });
  fs.writeFileSync(path.join(install, 'granola'), '');
  fs.writeFileSync(path.join(install, 'granola.sh'), '');
  const env = { XDG_CONFIG_HOME: path.join(root, 'config') };
  return { root, env, execPath: path.join(install, 'granola') };
}

test('enable writes an autostart entry that starts the launcher, disable removes it', () => {
  const { root, env, execPath } = sandbox();
  const app = {};
  autostart.install(app, { env, execPath });
  const file = path.join(root, 'config', 'autostart', 'granola.desktop');

  assert.equal(app.getLoginItemSettings().openAtLogin, false);
  app.setLoginItemSettings({ openAtLogin: true });
  assert.equal(app.getLoginItemSettings().openAtLogin, true);
  const entry = fs.readFileSync(file, 'utf8');
  assert.match(entry, /^\[Desktop Entry\]\n/);
  // The path has a space, so the Exec value must be quoted.
  assert.ok(entry.includes(`Exec="${path.join(path.dirname(execPath), 'granola.sh')}"\n`), entry);

  app.setLoginItemSettings({ openAtLogin: false });
  assert.equal(fs.existsSync(file), false);
  assert.equal(app.getLoginItemSettings().openAtLogin, false);
  // Disabling twice is fine.
  app.setLoginItemSettings({ openAtLogin: false });
});

test('falls back to the binary when there is no launcher', () => {
  const { env, execPath } = sandbox();
  fs.rmSync(path.join(path.dirname(execPath), 'granola.sh'));
  assert.ok(autostart.desktopEntry(execPath).includes(`Exec="${execPath}"\n`));
  autostart.setOpenAtLogin(true, { env, execPath });
  assert.equal(autostart.isOpenAtLogin({ env }), true);
});

test('Exec quoting escapes the reserved characters', () => {
  assert.equal(autostart.quoteExecArg('/home/me/granola.sh'), '/home/me/granola.sh');
  assert.equal(autostart.quoteExecArg('/a b/"$x`\\'), '"/a b/\\"\\$x\\`\\\\"');
});

test('an AppImage launcher is started directly, without the mount-path icon', () => {
  const { env, execPath } = sandbox();
  const app = {};
  autostart.install(app, { env, execPath, launcher: '/home/me/Apps/Granola.AppImage' });
  app.setLoginItemSettings({ openAtLogin: true });
  const entry = fs.readFileSync(autostart.autostartFile(env), 'utf8');
  assert.ok(entry.includes('Exec=/home/me/Apps/Granola.AppImage\n'), entry);
  assert.ok(!entry.includes('Icon='), entry);
});
