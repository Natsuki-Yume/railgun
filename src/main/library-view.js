// Shared read-model helpers for "series with progress attached" and "full series detail",
// used by both the desktop IPC handlers (ipc/series-handlers.js) and the remote server's
// REST routes (remote-server/routes.js) — the two front doors onto the same query layer.
const seriesQ = require('./db/queries/series');
const seasonsQ = require('./db/queries/seasons');
const episodesQ = require('./db/queries/episodes');
const { getSeriesProgressPointer } = require('./db/queries/series-progress');

function withProgress(db, series) {
  const progress = getSeriesProgressPointer(db, series.id);
  return { ...series, progress, displayPosterPath: seriesQ.resolveDisplayPoster(db, series, progress) };
}

function buildSeriesDetail(db, seriesId, opts = {}) {
  const includeHidden = !!opts.includeHidden;
  const series = seriesQ.getSeriesById(db, seriesId);
  if (!series) throw new Error('Series not found: ' + seriesId);
  const seasons = seasonsQ.listSeasonsForSeries(db, seriesId, { includeHidden });
  const visibleSeasons = includeHidden ? seasons.filter((s) => !s.is_hidden) : seasons;
  const currentSeasonId =
    series.current_season_id || (visibleSeasons[0] && visibleSeasons[0].id) || null;
  const episodes = currentSeasonId
    ? episodesQ.listEpisodesForSeason(db, currentSeasonId, { includeHidden })
    : [];
  return { series: withProgress(db, series), seasons, currentSeasonId, episodes };
}

module.exports = { withProgress, buildSeriesDetail };
