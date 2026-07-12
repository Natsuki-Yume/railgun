const seriesQ = require('../db/queries/series');
const seasonsQ = require('../db/queries/seasons');
const episodesQ = require('../db/queries/episodes');
const { withProgress, buildSeriesDetail } = require('../library-view');

module.exports = function registerSeriesHandlers({ db, handle, thumbnailQueue }) {
  handle('library:getSeriesList', () => seriesQ.listSeries(db).map((s) => withProgress(db, s)));

  handle('library:getContinueWatching', () => {
    const entries = seriesQ.getContinueWatching(db);
    if (thumbnailQueue) thumbnailQueue.enqueuePriority(entries.map((e) => e.episode));
    return entries;
  });

  handle('library:getSeriesDetail', (seriesId, opts) => {
    const detail = buildSeriesDetail(db, seriesId, opts);
    if (thumbnailQueue) thumbnailQueue.enqueuePriority(detail.episodes);
    return detail;
  });

  handle('library:getSeasonEpisodes', (seasonId, opts) => {
    const episodes = episodesQ.listEpisodesForSeason(db, seasonId, opts || { includeHidden: false });
    if (thumbnailQueue) thumbnailQueue.enqueuePriority(episodes);
    return episodes;
  });
  handle('library:setCurrentSeason', (seriesId, seasonId) => seriesQ.setCurrentSeason(db, seriesId, seasonId));

  handle('rewatch:adjust', (seriesId, delta) => seriesQ.adjustRewatch(db, seriesId, delta));
  handle('rewatch:fromStart', (seriesId, opts) => seriesQ.rewatchFromStart(db, seriesId, opts));

  handle('overrides:renameSeason', (seasonId, name) => seasonsQ.renameSeason(db, seasonId, name));
  handle('overrides:reorderSeasons', (seriesId, orderedSeasonIds) =>
    seasonsQ.reorderSeasons(db, seriesId, orderedSeasonIds)
  );
  handle('overrides:setSeasonHidden', (seasonId, hidden) => seasonsQ.setSeasonHidden(db, seasonId, hidden));
  handle('overrides:setEpisodeNumber', (episodeId, number) =>
    episodesQ.setEpisodeNumberOverride(db, episodeId, number)
  );
  handle('overrides:setEpisodeHidden', (episodeId, hidden) => episodesQ.setEpisodeHidden(db, episodeId, hidden));
};
