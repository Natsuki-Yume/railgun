const settingsQ = require('../db/queries/settings');

// Checked fresh on every request rather than cached at server-start time, so regenerating
// the token in Settings takes effect immediately without needing an app/server restart.
// Accepts the token from either an Authorization header (JSON API calls) or a `token`
// query param (the only option for <video>/<img> src attributes, which can't set headers).
function requireToken(db) {
  return function tokenMiddleware(req, res, next) {
    const settings = settingsQ.getSettings(db);
    const expected = settings.remote_server_token;
    if (!expected) {
      res.status(503).json({ error: 'Remote server token not configured yet' });
      return;
    }

    const header = req.get('authorization') || '';
    const bearerToken = header.startsWith('Bearer ') ? header.slice(7) : null;
    const provided = bearerToken || req.query.token;

    if (provided !== expected) {
      res.status(401).json({ error: 'Invalid or missing token' });
      return;
    }
    next();
  };
}

module.exports = { requireToken };
