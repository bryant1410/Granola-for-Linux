'use strict';
// Electron's app.setLoginItemSettings() and getLoginItemSettings() only work on
// macOS and Windows. On Linux the setter does nothing and the getter always
// says openAtLogin: false, so Granola's "Open Granola when you log in" toggle
// flips back off. Back both with an XDG autostart entry instead.

const fs = require('fs');
const os = require('os');
const path = require('path');

function autostartFile(env = process.env) {
  const config = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(config, 'autostart', 'granola.desktop');
}

// Quote one Exec argument as the Desktop Entry spec asks: wrap it in double
// quotes and backslash-escape ", `, $ and \.
function quoteExecArg(arg) {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(arg)) return arg;
  return '"' + arg.replace(/(["`$\\])/g, '\\$1') + '"';
}

// The launcher granola.sh sits next to the binary and restores the system
// audio monitor volume, so start that when it is there.
function launcherPath(execPath) {
  const sh = path.join(path.dirname(execPath), 'granola.sh');
  return fs.existsSync(sh) ? sh : execPath;
}

// `launcher` overrides what the entry starts: an AppImage passes its own file,
// since the binary's path inside the AppImage mount changes every run (so the
// icon next to it is left out too).
function desktopEntry(execPath, launcher) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Granola',
    'Comment=AI Notepad for meetings',
    `Exec=${quoteExecArg(launcher || launcherPath(execPath))}`,
    ...(launcher ? [] : [`Icon=${path.join(path.dirname(execPath), 'granola-icon.png')}`]),
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

function setOpenAtLogin(enabled, { execPath = process.execPath, env = process.env, launcher } = {}) {
  const file = autostartFile(env);
  if (enabled) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, desktopEntry(execPath, launcher));
  } else {
    fs.rmSync(file, { force: true });
  }
}

function isOpenAtLogin({ env = process.env } = {}) {
  return fs.existsSync(autostartFile(env));
}

// Replace the two Electron methods on `app`. Opened-at-login is reported as
// false so the window shows normally: a hidden start relies on the tray, which
// some desktops (GNOME without an AppIndicator extension) do not display.
function install(app, opts = {}) {
  app.setLoginItemSettings = (settings = {}) => setOpenAtLogin(!!settings.openAtLogin, opts);
  app.getLoginItemSettings = () => {
    const on = isOpenAtLogin(opts);
    return {
      openAtLogin: on,
      openAsHidden: false,
      wasOpenedAtLogin: false,
      wasOpenedAsHidden: false,
      restoreState: false,
      executableWillLaunchAtLogin: on,
      launchItems: [],
    };
  };
}

module.exports = { autostartFile, quoteExecArg, desktopEntry, setOpenAtLogin, isOpenAtLogin, install };
