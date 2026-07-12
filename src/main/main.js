const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { getDb } = require('./db/db');
const { registerIpcHandlers } = require('./ipc');
const { startProgressWatcher } = require('./mpv-bridge/progress-watcher');
const { createThumbnailQueue } = require('./thumbnails/queue');
const episodesQ = require('./db/queries/episodes');
const settingsQ = require('./db/queries/settings');
const { scanLibrary } = require('./library-scanner/scanner');
const { reconcileLibrary } = require('./library-scanner/reconcile');
const { startRemoteServer, stopRemoteServer } = require('./remote-server');
const { killAllJobs: killTranscodeJobs, scheduleEvictionCheck } = require('./remote-server/transcode');

let mainWindow = null;
let thumbnailQueue = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#0b0b0f',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Runs before the window loads so the first paint already reflects fresh data. Skips
// silently on a fresh/unconfigured install (default library_root_path won't exist on
// most machines) — Settings' existing empty-state messaging covers that case.
function autoRescanOnLaunch(db) {
  const settings = settingsQ.getSettings(db);
  if (!settings.library_root_path || !fs.existsSync(settings.library_root_path)) return;
  try {
    const scanResult = scanLibrary(settings.library_root_path, [app.getAppPath()]);
    reconcileLibrary(db, scanResult);
  } catch (err) {
    console.error('Auto-rescan on launch failed:', err);
  }
}

app.whenReady().then(() => {
  const db = getDb();

  autoRescanOnLaunch(db);

  thumbnailQueue = createThumbnailQueue(db, (payload) => {
    if (mainWindow) mainWindow.webContents.send('thumbnail:ready', payload);
  });

  registerIpcHandlers(db, () => mainWindow, thumbnailQueue);
  startProgressWatcher(db, (payload) => {
    if (mainWindow) mainWindow.webContents.send('progress:updated', payload);
    // Watching on desktop can just as well finish off an episode a phone-driven
    // transcode had already cached — same debounced eviction either way.
    scheduleEvictionCheck(db, payload.episodeId);
  });

  const settings = settingsQ.getSettings(db);
  if (settings.remote_server_enabled) {
    startRemoteServer(db, { getMainWindow: () => mainWindow });
  }

  createWindow();

  // Background, low-priority: fills in thumbnails for anything not covered yet
  // (no-ops entirely if ffmpeg isn't available — see thumbnails/generator.js).
  thumbnailQueue.enqueueMany(episodesQ.getEpisodesMissingThumbnails(db));

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  killTranscodeJobs();
  stopRemoteServer();
});

module.exports = { getMainWindow: () => mainWindow };
