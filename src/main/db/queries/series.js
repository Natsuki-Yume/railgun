const { isSeriesFullyWatched, isSeasonFullyWatched, getSeriesProgressPointer } = require('./series-progress');
const seasonsQ = require('./seasons');
const episodesQ = require('./episodes');

function nowIso() {
  return new Date().toISOString();
}

function listSeries(db) {
  return db
    .prepare(
      `SELECT s.*,
        (SELECT COUNT(*) FROM seasons se WHERE se.series_id = s.id AND se.is_hidden = 0) AS season_count,
        (SELECT COUNT(*) FROM episodes e
           JOIN seasons se ON se.id = e.season_id
           WHERE se.series_id = s.id AND e.is_hidden = 0) AS episode_count
       FROM series s
       ORDER BY s.display_name COLLATE NOCASE ASC`
    )
    .all();
}

function getSeriesById(db, id) {
  return db.prepare('SELECT * FROM series WHERE id = ?').get(id);
}

// Multi-season series usually only have a poster per-season folder, not one dropped
// directly in the series folder itself — so series.poster_path is often empty for them.
// Resolves which poster to show on the dashboard grid card: the current progress pointer's
// season poster if the series has any progress, else season 1's poster, falling back to
// the series-level poster (covers single-season shows and any franchise-level cover art).
function resolveDisplayPoster(db, series, pointer) {
  const seasons = seasonsQ.listSeasonsForSeries(db, series.id, { includeHidden: false });
  if (seasons.length === 0) return series.poster_path || null;
  const targetSeason =
    pointer && pointer.seasonId ? seasons.find((s) => s.id === pointer.seasonId) || seasons[0] : seasons[0];
  return (targetSeason && targetSeason.poster_path) || series.poster_path || null;
}

function getSeriesByFolderPath(db, folderPath) {
  return db.prepare('SELECT * FROM series WHERE folder_path = ?').get(folderPath);
}

// Uses the shared series-progress pointer (see series-progress.js) so this covers all
// three "something to continue" cases: mid-episode resume, up-next after finishing one,
// and caught-up-on-the-last-episode (offered as a replay, matching how Crunchyroll shows
// a finished-and-no-more-content series). A series with no progress at all is excluded.
function getContinueWatching(db, limit = 10) {
  const allSeries = db.prepare('SELECT id, display_name, poster_path FROM series').all();
  const entries = [];

  for (const s of allSeries) {
    const pointer = getSeriesProgressPointer(db, s.id);
    if (!pointer.pointerEpisode) continue;
    const season = seasonsQ.getSeasonById(db, pointer.seasonId);
    entries.push({
      seriesId: s.id,
      seriesDisplayName: s.display_name,
      seriesPosterPath: s.poster_path,
      seasonDisplayName: season ? season.custom_name || season.display_name : s.display_name,
      episode: pointer.pointerEpisode,
      status: pointer.status,
      continuousPosition: pointer.continuousPosition,
      totalEpisodes: pointer.totalEpisodes,
      seasonNumber: pointer.seasonNumber,
      positionInSeason: pointer.positionInSeason,
      sortTimestamp: pointer.sortTimestamp,
    });
  }

  entries.sort((a, b) => (b.sortTimestamp || '').localeCompare(a.sortTimestamp || ''));
  return entries.slice(0, limit);
}

function insertSeries(db, { folder_path, display_name, franchise_name, poster_path }) {
  const ts = nowIso();
  const info = db
    .prepare(
      `INSERT INTO series (folder_path, display_name, franchise_name, poster_path, created_at, updated_at)
       VALUES (@folder_path, @display_name, @franchise_name, @poster_path, @ts, @ts)`
    )
    .run({ folder_path, display_name, franchise_name: franchise_name || null, poster_path: poster_path || null, ts });
  return getSeriesById(db, info.lastInsertRowid);
}

// Refreshed on every rescan: poster is not user-customized so it's safe to overwrite.
// display_name / franchise_name are also folder-derived (not user-editable in v1), refreshed too.
function refreshSeriesFromScan(db, seriesId, { display_name, franchise_name, poster_path }) {
  db.prepare(
    `UPDATE series SET display_name = ?, franchise_name = ?, poster_path = ?, updated_at = ? WHERE id = ?`
  ).run(display_name, franchise_name || null, poster_path || null, nowIso(), seriesId);
}

function setCurrentSeason(db, seriesId, seasonId) {
  db.prepare('UPDATE series SET current_season_id = ?, updated_at = ? WHERE id = ?').run(
    seasonId,
    nowIso(),
    seriesId
  );
  return getSeriesById(db, seriesId);
}

function adjustRewatch(db, seriesId, delta) {
  const series = getSeriesById(db, seriesId);
  if (!series) return null;
  const next = Math.max(0, series.rewatch_count + delta);
  db.prepare('UPDATE series SET rewatch_count = ?, updated_at = ? WHERE id = ?').run(
    next,
    nowIso(),
    seriesId
  );
  return getSeriesById(db, seriesId);
}

// Full (or season-scoped) reset of a series' watch progress. "Rewatch" is deliberate and
// manual only (see resolver.js's frozen-episode guard) — this is the one place
// rewatch_count auto-changes, and only because the user explicitly confirmed a "Rewatch
// from start" action. Bumping the counter is conditional: if the reset scope (whole series,
// or just the chosen season) was left mid-way — not 100% watched — this is a "start over"
// (forgot the plot, want fresh context) rather than a genuine rewatch.
// scope: 'series' (default) resets every episode across all seasons; 'season' resets only
// the given seasonId. Returns the id of the first episode in the reset scope so the caller
// can auto-play it.
function rewatchFromStart(db, seriesId, { scope = 'series', seasonId = null } = {}) {
  const wasFullyWatched =
    scope === 'season' ? isSeasonFullyWatched(db, seasonId) : isSeriesFullyWatched(db, seriesId);
  const ts = nowIso();

  const tx = db.transaction(() => {
    if (scope === 'season') {
      db.prepare(
        `UPDATE episodes SET watch_state = 'unwatched', position_seconds = 0, last_watched_at = NULL, updated_at = ?
         WHERE season_id = ?`
      ).run(ts, seasonId);
    } else {
      db.prepare(
        `UPDATE episodes SET watch_state = 'unwatched', position_seconds = 0, last_watched_at = NULL, updated_at = ?
         WHERE season_id IN (SELECT id FROM seasons WHERE series_id = ?)`
      ).run(ts, seriesId);

      const firstSeason = db
        .prepare('SELECT id FROM seasons WHERE series_id = ? AND is_hidden = 0 ORDER BY sort_order LIMIT 1')
        .get(seriesId);
      db.prepare('UPDATE series SET current_season_id = ?, updated_at = ? WHERE id = ?').run(
        firstSeason ? firstSeason.id : null,
        ts,
        seriesId
      );
    }

    if (wasFullyWatched) {
      db.prepare('UPDATE series SET rewatch_count = rewatch_count + 1, updated_at = ? WHERE id = ?').run(
        ts,
        seriesId
      );
    }
  });
  tx();

  const firstEpisode =
    scope === 'season'
      ? episodesQ.getFirstEpisodeOfSeason(db, seasonId)
      : episodesQ.getFirstEpisodeOfSeries(db, seriesId);

  return {
    series: getSeriesById(db, seriesId),
    rewatchBumped: wasFullyWatched,
    firstEpisodeId: firstEpisode ? firstEpisode.id : null,
  };
}

module.exports = {
  listSeries,
  getSeriesById,
  getSeriesByFolderPath,
  getContinueWatching,
  resolveDisplayPoster,
  insertSeries,
  refreshSeriesFromScan,
  setCurrentSeason,
  adjustRewatch,
  rewatchFromStart,
};
