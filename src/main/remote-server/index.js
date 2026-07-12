const path = require('path');
const os = require('os');
const express = require('express');
const settingsQ = require('../db/queries/settings');
const { requireToken } = require('./auth');
const { buildApiRouter, buildMediaRouter } = require('./routes');
const { sweepStaleCache } = require('./transcode');

const MOBILE_CLIENT_DIR = path.join(__dirname, '..', '..', 'mobile');
const NODE_MODULES_DIR = path.join(__dirname, '..', '..', '..', 'node_modules');

// @jellyfin/libass-wasm (client-side libass rendering for ASS/SSA subtitles — see
// ADR-0002) ships as a plain classic script (sets a global, no ESM/bare-specifier imports),
// so unlike a bundler-oriented package it just needs its dist/js directory served over
// HTTP — mounted individually rather than all of node_modules, to avoid exposing unrelated
// packages (e.g. better-sqlite3's native build).
const LIBASS_WASM_DIR = path.join(NODE_MODULES_DIR, '@jellyfin', 'libass-wasm', 'dist', 'js');

let httpServer = null;

// All non-internal IPv4 addresses across every interface — shown in Settings so the user
// knows which URL to type into their phone (a machine can have more than one, e.g. wifi +
// ethernet both up).
function getLanAddresses() {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const iface of Object.values(nets)) {
    for (const entry of iface || []) {
      if (entry.family === 'IPv4' && !entry.internal) addresses.push(entry.address);
    }
  }
  return addresses;
}

function isRunning() {
  return httpServer !== null;
}

// Starts (or no-ops if already running) the remote HTTP server. Bound to all interfaces
// (0.0.0.0) rather than a specific LAN adapter — practical necessity since a machine can
// have more than one active interface (wifi + ethernet) and picking "the" LAN one isn't
// reliable. The actual LAN-only guarantee comes from not port-forwarding the router, not
// from the bind address; see docs/adr/0001-remote-mobile-access.md.
function startRemoteServer(db, { getMainWindow } = {}) {
  if (httpServer) return httpServer;

  settingsQ.ensureRemoteServerToken(db);
  const settings = settingsQ.getSettings(db);

  // Catches transcode cache files that should've been evicted last session but weren't
  // (app closed before the debounce fired) — see transcode.js.
  sweepStaleCache(db);

  const app = express();
  app.use(express.json());

  // Static app shell (HTML/CSS/JS) is served token-free — it's inert without data, and the
  // page itself is how the user enters the token in the first place. Only /api and /media
  // (actual data and file bytes) are gated.
  app.use(express.static(MOBILE_CLIENT_DIR));
  app.use('/vendor/libass-wasm', express.static(LIBASS_WASM_DIR));

  app.use(
    '/api',
    requireToken(db),
    buildApiRouter(db, {
      onProgressUpdate: (payload) => {
        const win = getMainWindow && getMainWindow();
        if (win) win.webContents.send('progress:updated', payload);
      },
    })
  );
  app.use('/media', requireToken(db), buildMediaRouter(db));

  httpServer = app.listen(settings.remote_server_port, () => {
    console.log(`Remote server listening on port ${settings.remote_server_port}`);
  });
  httpServer.on('error', (err) => {
    console.error('Remote server failed to start:', err);
    httpServer = null;
  });

  return httpServer;
}

function stopRemoteServer() {
  if (!httpServer) return;
  httpServer.close();
  httpServer = null;
}

module.exports = { startRemoteServer, stopRemoteServer, isRunning, getLanAddresses };
