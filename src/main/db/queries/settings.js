const crypto = require('crypto');

function getSettings(db) {
  return db.prepare('SELECT * FROM app_settings WHERE id = 1').get();
}

function updateSettings(db, partial) {
  const allowed = [
    'library_root_path',
    'mpv_exe_path',
    'mpv_script_installed_version',
    'ffmpeg_exe_path',
    'remote_server_enabled',
    'remote_server_port',
  ];
  const fields = Object.keys(partial).filter((k) => allowed.includes(k));
  if (fields.length === 0) return getSettings(db);

  const setClause = fields.map((f) => `${f} = @${f}`).join(', ');
  db.prepare(`UPDATE app_settings SET ${setClause} WHERE id = 1`).run(partial);
  return getSettings(db);
}

// Generates the token lazily on first use rather than at migration time, since
// crypto.randomBytes isn't something a plain .sql migration file can produce.
function ensureRemoteServerToken(db) {
  const settings = getSettings(db);
  if (settings.remote_server_token) return settings.remote_server_token;
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare('UPDATE app_settings SET remote_server_token = ? WHERE id = 1').run(token);
  return token;
}

function regenerateRemoteServerToken(db) {
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare('UPDATE app_settings SET remote_server_token = ? WHERE id = 1').run(token);
  return token;
}

module.exports = { getSettings, updateSettings, ensureRemoteServerToken, regenerateRemoteServerToken };
