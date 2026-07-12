const settingsQ = require('../db/queries/settings');
const { startRemoteServer, stopRemoteServer, isRunning, getLanAddresses } = require('../remote-server');
const { clearTranscodeCache } = require('../remote-server/transcode');

function buildInfo(db) {
  const settings = settingsQ.getSettings(db);
  return {
    enabled: !!settings.remote_server_enabled,
    port: settings.remote_server_port,
    token: settings.remote_server_token,
    lanAddresses: getLanAddresses(),
    running: isRunning(),
  };
}

module.exports = function registerRemoteServerHandlers({ db, handle, getMainWindow }) {
  settingsQ.ensureRemoteServerToken(db);

  handle('remoteServer:getInfo', () => buildInfo(db));

  handle('remoteServer:setEnabled', (enabled) => {
    settingsQ.updateSettings(db, { remote_server_enabled: enabled ? 1 : 0 });
    if (enabled) {
      startRemoteServer(db, { getMainWindow });
    } else {
      stopRemoteServer();
    }
    return buildInfo(db);
  });

  // Port changes only take effect on next server start (restarts it immediately if
  // currently running, rather than requiring a full app restart).
  handle('remoteServer:setPort', (port) => {
    settingsQ.updateSettings(db, { remote_server_port: port });
    if (isRunning()) {
      stopRemoteServer();
      startRemoteServer(db, { getMainWindow });
    }
    return buildInfo(db);
  });

  handle('remoteServer:regenerateToken', () => {
    settingsQ.regenerateRemoteServerToken(db);
    return buildInfo(db);
  });

  handle('remoteServer:clearTranscodeCache', () => {
    clearTranscodeCache();
    return { cleared: true };
  });
};
