const seasonsQ = require('./seasons');
const episodesQ = require('./episodes');

// Flattens all non-hidden episodes across all non-hidden seasons of a series into one
// continuous, 1-indexed list (S1E1, S1E2, ..., S2E1, ...), tagging each with its
// continuous position and per-season position. This is the shared basis for both the
// Continue Watching pointer and the "18/72" progress pill.
function buildContinuousEpisodeList(db, seriesId) {
  const seasons = seasonsQ.listSeasonsForSeries(db, seriesId, { includeHidden: false });
  const list = [];
  let continuousPosition = 0;
  seasons.forEach((season, seasonIndex) => {
    const episodes = episodesQ.listEpisodesForSeason(db, season.id, { includeHidden: false });
    episodes.forEach((episode, episodeIndex) => {
      continuousPosition += 1;
      list.push({
        episode,
        season,
        continuousPosition,
        seasonNumber: seasonIndex + 1,
        positionInSeason: episodeIndex + 1,
      });
    });
  });
  return list;
}

function toPointerResult(item, status, totalEpisodes, seasonCount, sortTimestamp) {
  return {
    pointerEpisode: item.episode,
    seasonId: item.season.id,
    status,
    continuousPosition: item.continuousPosition,
    totalEpisodes,
    seasonNumber: item.seasonNumber,
    positionInSeason: item.positionInSeason,
    seasonCount,
    // When this series was last actually touched — for 'upNext' this is the *previous*
    // episode's timestamp (the one that was just finished), since the pointer episode
    // itself has never been opened yet. Used to order Continue Watching by recency.
    sortTimestamp,
  };
}

// Answers "where is this series at, right now?" for a given series:
// - 'none': nothing watched/started yet.
// - 'resume': mid-way through an episode, pointer = that episode.
// - 'upNext': just finished an episode and there's a next one, pointer = the next one.
// - 'caughtUp': just finished the final episode, pointer = that same (last) episode.
function getSeriesProgressPointer(db, seriesId) {
  const list = buildContinuousEpisodeList(db, seriesId);
  const totalEpisodes = list.length;
  const seasonCount = new Set(list.map((item) => item.season.id)).size;

  if (totalEpisodes === 0) {
    return { pointerEpisode: null, status: 'none', totalEpisodes: 0, seasonCount: 0 };
  }

  let lastTouchedIndex = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    const state = list[i].episode.watch_state;
    if (state === 'started' || state === 'watched') {
      lastTouchedIndex = i;
      break;
    }
  }

  if (lastTouchedIndex === -1) {
    return { pointerEpisode: null, status: 'none', totalEpisodes, seasonCount };
  }

  const lastTouched = list[lastTouchedIndex];
  const sortTimestamp = lastTouched.episode.last_watched_at;

  if (lastTouched.episode.watch_state === 'started') {
    return toPointerResult(lastTouched, 'resume', totalEpisodes, seasonCount, sortTimestamp);
  }

  if (lastTouchedIndex + 1 < list.length) {
    return toPointerResult(list[lastTouchedIndex + 1], 'upNext', totalEpisodes, seasonCount, sortTimestamp);
  }

  return toPointerResult(lastTouched, 'caughtUp', totalEpisodes, seasonCount, sortTimestamp);
}

// All non-hidden episodes across all non-hidden seasons are watched.
function isSeriesFullyWatched(db, seriesId) {
  const list = buildContinuousEpisodeList(db, seriesId);
  if (list.length === 0) return false;
  return list.every((item) => item.episode.watch_state === 'watched');
}

// All non-hidden episodes of one specific season are watched — used when rewatching just
// the current season rather than the whole series.
function isSeasonFullyWatched(db, seasonId) {
  const episodes = episodesQ.listEpisodesForSeason(db, seasonId, { includeHidden: false });
  if (episodes.length === 0) return false;
  return episodes.every((e) => e.watch_state === 'watched');
}

module.exports = {
  buildContinuousEpisodeList,
  getSeriesProgressPointer,
  isSeriesFullyWatched,
  isSeasonFullyWatched,
};
