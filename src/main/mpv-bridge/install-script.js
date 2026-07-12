const fs = require('fs');
const path = require('path');
const { mpvScriptTargetPath, mpvScriptsDir } = require('../paths');
const settingsQ = require('../db/queries/settings');

// Bumped whenever src/lua/track-progress.lua changes in a way users should pick up.
const SCRIPT_VERSION = 'v1';
const SOURCE_PATH = path.join(__dirname, '..', '..', 'lua', 'track-progress.lua');

function getStatus(db) {
  const settings = settingsQ.getSettings(db);
  const installedVersion = settings.mpv_script_installed_version || null;
  const installedExists = fs.existsSync(mpvScriptTargetPath);
  return {
    bundledVersion: SCRIPT_VERSION,
    installedVersion,
    installedExists,
    upToDate: installedExists && installedVersion === SCRIPT_VERSION,
  };
}

// Copies the bundled Lua script into mpv's scripts folder under its own specific filename
// only — never touches or even lists other files there, so a user's other scripts (e.g.
// VolumeStamp.lua) are untouched. mpv must be restarted afterward to pick it up.
function installScript(db) {
  fs.mkdirSync(mpvScriptsDir, { recursive: true });
  const content = fs.readFileSync(SOURCE_PATH, 'utf8');
  fs.writeFileSync(mpvScriptTargetPath, content, 'utf8');
  settingsQ.updateSettings(db, { mpv_script_installed_version: SCRIPT_VERSION });
  return getStatus(db);
}

module.exports = { getStatus, installScript, SCRIPT_VERSION };
