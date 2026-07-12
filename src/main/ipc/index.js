const { ipcMain } = require('electron');
const registerSeriesHandlers = require('./series-handlers');
const registerSettingsHandlers = require('./settings-handlers');
const registerLibraryHandlers = require('./library-handlers');
const registerPlaybackHandlers = require('./playback-handlers');
const registerRemoteServerHandlers = require('./remote-server-handlers');

function wrap(handler) {
  return async (event, ...args) => {
    try {
      const data = await handler(...args);
      return { ok: true, data };
    } catch (err) {
      console.error(err);
      return { ok: false, error: err.message || String(err) };
    }
  };
}

function handle(channel, handler) {
  ipcMain.handle(channel, wrap(handler));
}

function registerIpcHandlers(db, getMainWindow, thumbnailQueue) {
  registerSeriesHandlers({ db, handle, thumbnailQueue });
  registerSettingsHandlers({ db, handle, thumbnailQueue });
  registerLibraryHandlers({ db, handle, thumbnailQueue });
  registerPlaybackHandlers({ db, handle, getMainWindow });
  registerRemoteServerHandlers({ db, handle, getMainWindow });
}

module.exports = { registerIpcHandlers, handle };
