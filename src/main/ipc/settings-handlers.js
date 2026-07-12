const fs = require('fs');
const { dialog, BrowserWindow } = require('electron');
const settingsQ = require('../db/queries/settings');
const mpvScript = require('../mpv-bridge/install-script');
const { findFfmpeg, resetFfmpegCache } = require('../thumbnails/generator');
const episodesQ = require('../db/queries/episodes');
const { thumbnailPathFor } = require('../paths');

module.exports = function registerSettingsHandlers({ db, handle, thumbnailQueue }) {
  handle('settings:get', () => settingsQ.getSettings(db));
  handle('settings:set', (partial) => {
    const updated = settingsQ.updateSettings(db, partial);
    if ('ffmpeg_exe_path' in partial) resetFfmpegCache();
    return updated;
  });

  handle('settings:browseForMpvExe', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const result = await dialog.showOpenDialog(win, {
      title: 'Select mpv.exe',
      properties: ['openFile'],
      filters: [{ name: 'Executable', extensions: ['exe'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  handle('settings:browseForLibraryRoot', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const result = await dialog.showOpenDialog(win, {
      title: 'Select anime library folder',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  handle('settings:browseForFfmpegExe', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const result = await dialog.showOpenDialog(win, {
      title: 'Select ffmpeg.exe',
      properties: ['openFile'],
      filters: [{ name: 'Executable', extensions: ['exe'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  handle('mpvScript:getStatus', () => mpvScript.getStatus(db));
  handle('mpvScript:install', () => mpvScript.installScript(db));

  handle('thumbnails:getStatus', () => ({ ffmpegFound: findFfmpeg(db) !== null, ffmpegPath: findFfmpeg(db) }));

  // Re-probes for ffmpeg without needing an app restart or touching the settings field —
  // useful right after installing ffmpeg while the app was already running (the detection
  // result is cached in memory for the process lifetime otherwise). Also re-kicks the
  // background queue in case items were sitting idle waiting for ffmpeg to appear.
  handle('thumbnails:recheck', () => {
    resetFfmpegCache();
    const status = { ffmpegFound: findFfmpeg(db) !== null, ffmpegPath: findFfmpeg(db) };
    if (status.ffmpegFound && thumbnailQueue) {
      thumbnailQueue.enqueueMany(episodesQ.getEpisodesMissingThumbnails(db));
    }
    return status;
  });

  // Forces every thumbnail to be regenerated from scratch — for when the extraction logic
  // itself changes (e.g. the seek-offset fix) and existing files on disk are stale, not
  // just missing. Deletes the actual files too so nothing lingers unreferenced.
  handle('thumbnails:regenerateAll', () => {
    const withThumbs = db.prepare('SELECT id FROM episodes WHERE thumbnail_path IS NOT NULL').all();
    for (const { id } of withThumbs) {
      const p = thumbnailPathFor(id);
      try { fs.unlinkSync(p); } catch (err) { /* already gone, fine */ }
    }
    episodesQ.clearAllThumbnails(db);
    const status = { ffmpegFound: findFfmpeg(db) !== null, ffmpegPath: findFfmpeg(db) };
    if (status.ffmpegFound && thumbnailQueue) {
      thumbnailQueue.enqueueMany(episodesQ.getEpisodesMissingThumbnails(db));
    }
    return status;
  });
};
