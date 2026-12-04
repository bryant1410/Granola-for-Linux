'use strict';
// Entry point added by granola-linux.sh. app.asar's package.json points here;
// this applies the Linux fixes, then loads Granola's own main process.
// @GRANOLA_MAIN@ is replaced with Granola's original "main" at build time.

if (process.platform === 'linux') {
  const { app } = require('electron');
  const appImage = process.env.APPIMAGE;

  if (appImage) {
    // Inside an AppImage built by make-appimage.sh. Granola's updater
    // (electron-updater) switches to AppImage mode when APPIMAGE is set, but
    // Granola publishes no Linux feed. Hide the variable from it, so it logs
    // "APPIMAGE env is not defined" and does nothing, as in a normal install.
    delete process.env.APPIMAGE;
    console.log("granola-linux: running from an AppImage, Granola's auto-updater is off");

    // app.relaunch() would start the binary inside the AppImage mount, which
    // goes away when this process exits. Relaunch the AppImage file instead.
    const relaunch = app.relaunch.bind(app);
    app.relaunch = (opts = {}) => relaunch({
      ...opts,
      execPath: appImage,
      args: opts.args ?? process.argv.slice(1),
    });
  }

  require('./linux-autostart.js').install(app, appImage ? { launcher: appImage } : {});
  require('./linux-login-guard.js').install(require('electron'));
  require('./linux-nub-drag.js').install(app);
}

require('./' + '@GRANOLA_MAIN@');
