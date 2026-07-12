const episodesQ = require('../db/queries/episodes');
const seasonsQ = require('../db/queries/seasons');
const seriesQ = require('../db/queries/series');

// Anime episodes typically run ~24min with the last ~2min being ED + credits + next-episode
// preview, so 85% is a more realistic "actually watched" mark than 90%.
const WATCHED_THRESHOLD = 0.85;
const STARTED_THRESHOLD = 0.1;

function normalizePath(p) {
  return p.replace(/\//g, '\\');
}

function computeWatchState(position, duration) {
  if (!duration || duration <= 0) return 'unwatched';
  const pct = position / duration;
  if (pct >= WATCHED_THRESHOLD) return 'watched';
  if (pct >= STARTED_THRESHOLD) return 'started';
  return 'unwatched';
}

// Shared by both progress-reporting paths (the mpv/Lua snapshot below, and the remote
// server's phone-playback progress endpoint): given an already-resolved episode plus an
// incoming position/duration, applies the frozen-episode guard, computes watch state, and
// persists it. Returns the same payload shape the renderer's progress:updated event (and
// the remote server's response) both rely on, or null if frozen.
function applyProgressToEpisode(db, episode, { position_seconds, duration_seconds }) {
  // Once an episode is watched, it's frozen: reopening it (e.g. jumping back to check
  // something mid-series) never changes its stored progress/state. This is deliberate,
  // not just a convenience — without it, briefly opening an old episode would hijack
  // Continue Watching (which sorts by last_watched_at) away from where you actually are.
  // The only way to unfreeze a series is the explicit "Rewatch from start" action
  // (series.js `rewatchFromStart`), which resets episodes back to unwatched first.
  if (episode.watch_state === 'watched') return null;

  const position = position_seconds;
  // Only trust an incoming duration when it's a real positive number — early snapshots
  // (right at file-loaded, or before the phone's <video> element has metadata) may not
  // know it yet, and we don't want to clobber a known good value with a transient nil/0.
  const duration = duration_seconds != null && duration_seconds > 0 ? duration_seconds : episode.duration_seconds;

  const watchState = computeWatchState(position, duration);
  episodesQ.updateProgress(db, episode.id, {
    position_seconds: position,
    duration_seconds: duration,
    watch_state: watchState,
    last_watched_at: new Date().toISOString(),
  });

  const season = seasonsQ.getSeasonById(db, episode.season_id);
  seriesQ.setCurrentSeason(db, season.series_id, season.id);

  return {
    episodeId: episode.id,
    seriesId: season.series_id,
    seasonId: season.id,
    positionSeconds: position,
    durationSeconds: duration,
    watchState,
  };
}

// Applies one mpv progress snapshot to the DB. Returns a payload for the renderer's
// progress:updated event, or null if the snapshot couldn't be resolved to a known episode
// (e.g. a file played outside the scanned library — it only becomes trackable after a
// rescan, by design; this never creates a phantom episode row), or if the episode is
// already watched (see the frozen-episode guard in applyProgressToEpisode).
function applyProgressSnapshot(db, snapshot) {
  if (!snapshot || !snapshot.path || snapshot.position_seconds == null) return null;

  const episode = episodesQ.getEpisodeByPath(db, normalizePath(snapshot.path));
  if (!episode) return null;

  return applyProgressToEpisode(db, episode, {
    position_seconds: snapshot.position_seconds,
    duration_seconds: snapshot.duration_seconds,
  });
}

module.exports = { applyProgressSnapshot, applyProgressToEpisode, computeWatchState };
