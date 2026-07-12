function nowIso() {
  return new Date().toISOString();
}

function listSeasonsForSeries(db, seriesId, { includeHidden = true } = {}) {
  const clause = includeHidden ? '' : 'AND is_hidden = 0';
  return db
    .prepare(
      `SELECT se.*,
        (SELECT COUNT(*) FROM episodes e WHERE e.season_id = se.id AND e.is_hidden = 0) AS episode_count
       FROM seasons se WHERE se.series_id = ? ${clause} ORDER BY se.sort_order ASC`
    )
    .all(seriesId);
}

function getSeasonById(db, id) {
  return db.prepare('SELECT * FROM seasons WHERE id = ?').get(id);
}

function getSeasonByFolderPath(db, folderPath) {
  return db.prepare('SELECT * FROM seasons WHERE folder_path = ?').get(folderPath);
}

// Used to append a newly-discovered season after whatever's already there, rather than
// placing it via raw scan-order index (which would collide with a manually reordered set).
function getMaxSortOrderForSeries(db, seriesId) {
  const row = db.prepare('SELECT MAX(sort_order) AS maxOrder FROM seasons WHERE series_id = ?').get(seriesId);
  return row && row.maxOrder != null ? row.maxOrder : -1;
}

function insertSeason(db, { series_id, folder_path, display_name, sort_order, is_hidden, is_special, poster_path, synopsis }) {
  const info = db
    .prepare(
      `INSERT INTO seasons (series_id, folder_path, display_name, sort_order, is_hidden, is_special, poster_path, synopsis, created_at)
       VALUES (@series_id, @folder_path, @display_name, @sort_order, @is_hidden, @is_special, @poster_path, @synopsis, @created_at)`
    )
    .run({
      series_id,
      folder_path,
      display_name,
      sort_order,
      is_hidden: is_hidden ? 1 : 0,
      is_special: is_special ? 1 : 0,
      poster_path: poster_path || null,
      synopsis: synopsis || null,
      created_at: nowIso(),
    });
  return getSeasonById(db, info.lastInsertRowid);
}

// Refreshed on rescan: display_name/poster/synopsis are folder-derived, not user data.
// sort_order is intentionally NOT touched here — once a season exists, its order is
// user-owned (set at insert time, then only ever changed via reorderSeasons). Overwriting
// it here on every rescan was a real bug: it silently discarded manual reordering the next
// time the app started (which auto-rescans on launch). custom_name and is_hidden are also
// user overrides and are never touched here.
function refreshSeasonFromScan(db, seasonId, { display_name, poster_path, synopsis }) {
  db.prepare('UPDATE seasons SET display_name = ?, poster_path = ?, synopsis = ? WHERE id = ?').run(
    display_name,
    poster_path || null,
    synopsis || null,
    seasonId
  );
}

function renameSeason(db, seasonId, customName) {
  db.prepare('UPDATE seasons SET custom_name = ? WHERE id = ?').run(customName || null, seasonId);
  return getSeasonById(db, seasonId);
}

function reorderSeasons(db, seriesId, orderedSeasonIds) {
  const update = db.prepare('UPDATE seasons SET sort_order = ? WHERE id = ? AND series_id = ?');
  const tx = db.transaction((ids) => {
    ids.forEach((id, index) => update.run(index, id, seriesId));
  });
  tx(orderedSeasonIds);
  return listSeasonsForSeries(db, seriesId);
}

function setSeasonHidden(db, seasonId, hidden) {
  db.prepare('UPDATE seasons SET is_hidden = ? WHERE id = ?').run(hidden ? 1 : 0, seasonId);
  return getSeasonById(db, seasonId);
}

module.exports = {
  listSeasonsForSeries,
  getSeasonById,
  getSeasonByFolderPath,
  getMaxSortOrderForSeries,
  insertSeason,
  refreshSeasonFromScan,
  renameSeason,
  reorderSeasons,
  setSeasonHidden,
};
