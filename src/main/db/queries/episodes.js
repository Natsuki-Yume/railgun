function nowIso() {
  return new Date().toISOString();
}

function listEpisodesForSeason(db, seasonId, { includeHidden = true } = {}) {
  const clause = includeHidden ? '' : 'AND is_hidden = 0';
  return db
    .prepare(`SELECT * FROM episodes WHERE season_id = ? ${clause} ORDER BY sort_order ASC`)
    .all(seasonId);
}

function getEpisodeById(db, id) {
  return db.prepare('SELECT * FROM episodes WHERE id = ?').get(id);
}

function getEpisodeByPath(db, filePath) {
  return db
    .prepare('SELECT * FROM episodes WHERE file_path = ? COLLATE NOCASE')
    .get(filePath);
}

function getMissingEpisodesForSeason(db, seasonId) {
  return db
    .prepare('SELECT * FROM episodes WHERE season_id = ? AND is_missing = 1')
    .all(seasonId);
}

function getFirstEpisodeOfSeason(db, seasonId) {
  return db
    .prepare('SELECT * FROM episodes WHERE season_id = ? AND is_hidden = 0 ORDER BY sort_order ASC LIMIT 1')
    .get(seasonId);
}

// First episode (non-hidden) of the first (lowest sort_order, non-hidden) season.
function getFirstEpisodeOfSeries(db, seriesId) {
  const firstSeason = db
    .prepare('SELECT id FROM seasons WHERE series_id = ? AND is_hidden = 0 ORDER BY sort_order ASC LIMIT 1')
    .get(seriesId);
  if (!firstSeason) return null;
  return getFirstEpisodeOfSeason(db, firstSeason.id);
}

function insertEpisode(
  db,
  { season_id, file_path, file_size, display_name, episode_number_detected, sort_order, is_special }
) {
  const ts = nowIso();
  const info = db
    .prepare(
      `INSERT INTO episodes
        (season_id, file_path, file_size, display_name, episode_number_detected, sort_order, is_special, created_at, updated_at)
       VALUES
        (@season_id, @file_path, @file_size, @display_name, @episode_number_detected, @sort_order, @is_special, @ts, @ts)`
    )
    .run({
      season_id,
      file_path,
      file_size: file_size || null,
      display_name,
      episode_number_detected: episode_number_detected ?? null,
      sort_order,
      is_special: is_special ? 1 : 0,
      ts,
    });
  return getEpisodeById(db, info.lastInsertRowid);
}

// Refreshed on rescan when the same path is re-found: only fields derived purely from disk.
function refreshEpisodeFromScan(db, episodeId, { file_size, display_name, episode_number_detected, sort_order }) {
  db.prepare(
    `UPDATE episodes SET file_size = ?, display_name = ?, episode_number_detected = ?, sort_order = ?, is_missing = 0, updated_at = ?
     WHERE id = ?`
  ).run(file_size || null, display_name, episode_number_detected ?? null, sort_order, nowIso(), episodeId);
}

function setMissing(db, episodeId, missing) {
  db.prepare('UPDATE episodes SET is_missing = ?, updated_at = ? WHERE id = ?').run(
    missing ? 1 : 0,
    nowIso(),
    episodeId
  );
}

// Rename-detection relink: path changed on disk but this DB row is judged the same file
// (matched by size + episode-number/name similarity in reconcile.js). Progress is preserved.
function relinkPath(db, episodeId, { file_path, file_size, display_name, sort_order }) {
  db.prepare(
    `UPDATE episodes SET file_path = ?, file_size = ?, display_name = ?, sort_order = ?, is_missing = 0, updated_at = ?
     WHERE id = ?`
  ).run(file_path, file_size || null, display_name, sort_order, nowIso(), episodeId);
}

function updateProgress(db, episodeId, { position_seconds, duration_seconds, watch_state, last_watched_at }) {
  const fields = [];
  const params = { id: episodeId, updated_at: nowIso() };

  fields.push('position_seconds = @position_seconds');
  params.position_seconds = position_seconds;

  if (duration_seconds != null) {
    fields.push('duration_seconds = @duration_seconds');
    params.duration_seconds = duration_seconds;
  }

  fields.push('watch_state = @watch_state');
  params.watch_state = watch_state;

  fields.push('last_watched_at = @last_watched_at');
  params.last_watched_at = last_watched_at;

  db.prepare(`UPDATE episodes SET ${fields.join(', ')}, updated_at = @updated_at WHERE id = @id`).run(params);
  return getEpisodeById(db, episodeId);
}

function setEpisodeNumberOverride(db, episodeId, number) {
  db.prepare('UPDATE episodes SET episode_number_override = ?, updated_at = ? WHERE id = ?').run(
    number === null || number === undefined ? null : number,
    nowIso(),
    episodeId
  );
  return getEpisodeById(db, episodeId);
}

function setEpisodeHidden(db, episodeId, hidden) {
  db.prepare('UPDATE episodes SET is_hidden = ?, updated_at = ? WHERE id = ?').run(
    hidden ? 1 : 0,
    nowIso(),
    episodeId
  );
  return getEpisodeById(db, episodeId);
}

function getEpisodesMissingThumbnails(db) {
  return db
    .prepare('SELECT * FROM episodes WHERE thumbnail_path IS NULL AND is_missing = 0')
    .all();
}

function setProbedStreams(db, episodeId, probedStreams) {
  db.prepare('UPDATE episodes SET probed_streams = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(probedStreams),
    nowIso(),
    episodeId
  );
}

function getProbedStreams(db, episodeId) {
  const row = db.prepare('SELECT probed_streams FROM episodes WHERE id = ?').get(episodeId);
  return row && row.probed_streams ? JSON.parse(row.probed_streams) : null;
}

function setThumbnailPath(db, episodeId, thumbnailPath) {
  db.prepare('UPDATE episodes SET thumbnail_path = ?, updated_at = ? WHERE id = ?').run(
    thumbnailPath,
    nowIso(),
    episodeId
  );
}

// Wipes every stored thumbnail reference so the background queue treats all episodes as
// missing again and regenerates them (used when the extraction logic itself changes, e.g.
// the seek-offset fix — old thumbnail files on disk are stale, not just absent).
function clearAllThumbnails(db) {
  db.prepare("UPDATE episodes SET thumbnail_path = NULL, updated_at = ? WHERE thumbnail_path IS NOT NULL").run(nowIso());
}

module.exports = {
  listEpisodesForSeason,
  getEpisodeById,
  getEpisodeByPath,
  getMissingEpisodesForSeason,
  getFirstEpisodeOfSeason,
  getFirstEpisodeOfSeries,
  getEpisodesMissingThumbnails,
  insertEpisode,
  refreshEpisodeFromScan,
  setMissing,
  relinkPath,
  updateProgress,
  setEpisodeNumberOverride,
  setEpisodeHidden,
  setThumbnailPath,
  clearAllThumbnails,
  setProbedStreams,
  getProbedStreams,
};
