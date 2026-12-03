'use strict';
// Entry point added by granola-linux.sh. app.asar's package.json points here;
// this applies the Linux fixes, then loads Granola's own main process.
// @GRANOLA_MAIN@ is replaced with Granola's original "main" at build time.

if (process.platform === 'linux') {
  const { app } = require('electron');
  require('./linux-autostart.js').install(app);
}

require('./' + '@GRANOLA_MAIN@');
