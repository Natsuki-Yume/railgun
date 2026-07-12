const express = require('express');
const fs = require('fs');

const seriesQ = require('../db/queries/series');
const seasonsQ = require('../db/queries/seasons');
const episodesQ = require('../db/queries/episodes');
const { getSeriesProgressPointer } = require('../db/queries/series-progress');
const { applyProgressToEpisode } = require('../mpv-bridge/resolver');
const { withProgress, buildSeriesDetail } = require('../library-view');
const { serveVideo, serveImage, serveGrowingFile } = require('./media');
const { findFfmpeg } = require('../thumbnails/generator');
const { getOrProbeStreams, extractSubtitleToVtt, extractSubtitleToAss } = require('../media-probe');
const {
  needsTranscode,
  isDefaultAudioTrack,
  getOrStartJob,
  scheduleEvictionCheck,
} = require('./transcode');
const { vttPathFor, assPathFor, ensureVttCacheDir } = require('../paths');

// media-probe.js already filters subtitles down to ones with a known renderMode ('ass' —
// rendered client-side with libass, or 'vtt' — converted to WebVTT for the native <track>
// element); this just picks the fields the client needs to build a track picker.
function listSubtitleTracks(probed) {
  if (!probed) return [];
  return probed.subtitles.map((s) => ({
    index: s.index,
    language: s.language,
    title: s.title,
    renderMode: s.renderMode,
  }));
}

// The episode immediately after this one — same season first, then the first episode of the
// next non-hidden season if this one was the season's last. Only the fields the mobile
// player's "Next Episode" button needs, not a full episode row.
function findNextEpisode(db, episode, season) {
  if (!season) return null;

  const seasonEpisodes = episodesQ.listEpisodesForSeason(db, season.id, { includeHidden: false });
  const currentIndex = seasonEpisodes.findIndex((e) => e.id === episode.id);
  if (currentIndex !== -1 && currentIndex < seasonEpisodes.length - 1) {
    return seasonEpisodes[currentIndex + 1];
  }

  const seriesSeasons = seasonsQ.listSeasonsForSeries(db, season.series_id, { includeHidden: false });
  const seasonIndex = seriesSeasons.findIndex((s) => s.id === season.id);
  for (let i = seasonIndex + 1; i < seriesSeasons.length; i++) {
    const first = episodesQ.getFirstEpisodeOfSeason(db, seriesSeasons[i].id);
    if (first) return first;
  }
  return null;
}

// Wraps an async route handler so a rejected promise becomes a JSON 500 instead of an
// unhandled rejection (Express 4 doesn't do this for you automatically).
function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

// onProgressUpdate lets main.js also push phone-driven progress to the desktop window's
// live UI (subscribeProgress), the same way mpv-driven progress already does.
function buildApiRouter(db, { onProgressUpdate } = {}) {
  const router = express.Router();

  router.get(
    '/series',
    asyncRoute(async (req, res) => {
      res.json(seriesQ.listSeries(db).map((s) => withProgress(db, s)));
    })
  );

  router.get(
    '/continue-watching',
    asyncRoute(async (req, res) => {
      res.json(seriesQ.getContinueWatching(db));
    })
  );

  router.get(
    '/series/:id',
    asyncRoute(async (req, res) => {
      const seriesId = Number(req.params.id);
      let detail;
      try {
        detail = buildSeriesDetail(db, seriesId);
      } catch (err) {
        res.status(404).json({ error: err.message });
        return;
      }
      res.json(detail);
    })
  );

  // Used by the mobile player view, which is opened directly by episode id (from a
  // Continue Watching card or an episode grid tile) without already knowing its season/series.
  router.get(
    '/episodes/:id',
    asyncRoute(async (req, res) => {
      const episode = episodesQ.getEpisodeById(db, Number(req.params.id));
      if (!episode) {
        res.status(404).json({ error: 'Episode not found' });
        return;
      }
      const season = seasonsQ.getSeasonById(db, episode.season_id);
      const series = season ? seriesQ.getSeriesById(db, season.series_id) : null;
      const ffmpegPath = findFfmpeg(db);
      const probed = getOrProbeStreams(db, ffmpegPath, episode);
      const subtitles = listSubtitleTracks(probed);
      const audioTracks = (probed && probed.audioTracks) || [];
      const chapters = (probed && probed.chapters) || [];
      const nextEpisode = findNextEpisode(db, episode, season);
      res.json({ episode, season, series, subtitles, audioTracks, chapters, nextEpisode });
    })
  );

  router.get(
    '/seasons/:id/episodes',
    asyncRoute(async (req, res) => {
      const seasonId = Number(req.params.id);
      res.json(episodesQ.listEpisodesForSeason(db, seasonId, { includeHidden: false }));
    })
  );

  router.post(
    '/series/:id/current-season',
    asyncRoute(async (req, res) => {
      const seriesId = Number(req.params.id);
      const seasonId = Number(req.body.seasonId);
      res.json(seriesQ.setCurrentSeason(db, seriesId, seasonId));
    })
  );

  router.post(
    '/progress/:episodeId',
    asyncRoute(async (req, res) => {
      const episodeId = Number(req.params.episodeId);
      const episode = episodesQ.getEpisodeById(db, episodeId);
      if (!episode) {
        res.status(404).json({ error: 'Episode not found: ' + episodeId });
        return;
      }
      const { position_seconds, duration_seconds } = req.body;
      if (typeof position_seconds !== 'number') {
        res.status(400).json({ error: 'position_seconds (number) is required' });
        return;
      }
      const result = applyProgressToEpisode(db, episode, { position_seconds, duration_seconds });
      if (result && onProgressUpdate) onProgressUpdate(result);
      // Any ping — even a "frozen, already watched" one from reopening — pushes out the
      // debounce, since it's evidence this episode is still actively being looked at.
      scheduleEvictionCheck(db, episodeId);
      res.json(result || { frozen: true });
    })
  );

  return router;
}

function buildMediaRouter(db) {
  const router = express.Router();

  router.get('/episode/:id', (req, res) => {
    const episode = episodesQ.getEpisodeById(db, Number(req.params.id));
    if (!episode) {
      res.status(404).json({ error: 'Episode not found' });
      return;
    }
    if (!fs.existsSync(episode.file_path)) {
      res.status(404).json({ error: 'File missing on disk' });
      return;
    }

    const ffmpegPath = findFfmpeg(db);
    const probed = getOrProbeStreams(db, ffmpegPath, episode);
    const audioTrackIndex = req.query.audioTrack != null ? Number(req.query.audioTrack) : null;

    // Even when the codecs themselves are already Chrome-compatible, picking a non-default
    // audio track still needs a (fast, video-copy) remux — Chrome doesn't expose a way to
    // switch between a native container's embedded audio tracks on its own.
    const needsJob = needsTranscode(probed, audioTrackIndex) || !isDefaultAudioTrack(probed, audioTrackIndex);
    if (!needsJob) {
      serveVideo(req, res, episode.file_path);
      return;
    }

    if (!ffmpegPath) {
      // Needs transcoding (or a track switch) but ffmpeg isn't configured — best-effort
      // serve the original rather than a hard failure; it just may not play, or may play
      // the wrong track, on this particular client.
      serveVideo(req, res, episode.file_path);
      return;
    }

    const job = getOrStartJob(ffmpegPath, episode, probed, audioTrackIndex);
    if (job.error) {
      res.status(500).json({ error: 'Transcode failed: ' + job.error.message });
      return;
    }
    if (job.done) {
      serveVideo(req, res, job.finalPath); // fully cached — normal Range/seek support
      return;
    }
    serveGrowingFile(req, res, job.partPath, job.finalPath, 'video/mp4', () => ({
      done: job.done,
      error: job.error,
    }));
  });

  router.get('/subtitle/:episodeId/:trackIndex', (req, res) => {
    const episode = episodesQ.getEpisodeById(db, Number(req.params.episodeId));
    if (!episode) {
      res.status(404).end();
      return;
    }
    const trackIndex = Number(req.params.trackIndex);
    const ffmpegPath = findFfmpeg(db);
    const probed = getOrProbeStreams(db, ffmpegPath, episode);
    const track = probed && probed.subtitles.find((s) => s.index === trackIndex);
    if (!track || !ffmpegPath) {
      res.status(404).end();
      return;
    }

    ensureVttCacheDir();
    if (track.renderMode === 'ass') {
      const assPath = assPathFor(episode.id, trackIndex);
      if (!extractSubtitleToAss(ffmpegPath, episode.file_path, trackIndex, assPath)) {
        res.status(500).json({ error: 'Subtitle extraction failed' });
        return;
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      fs.createReadStream(assPath).pipe(res);
      return;
    }

    const vttPath = vttPathFor(episode.id, trackIndex);
    if (!extractSubtitleToVtt(ffmpegPath, episode.file_path, trackIndex, vttPath)) {
      res.status(500).json({ error: 'Subtitle extraction failed' });
      return;
    }
    res.setHeader('Content-Type', 'text/vtt');
    fs.createReadStream(vttPath).pipe(res);
  });

  router.get('/thumbnail/:id', (req, res) => {
    const episode = episodesQ.getEpisodeById(db, Number(req.params.id));
    if (!episode || !episode.thumbnail_path) {
      res.status(404).end();
      return;
    }
    serveImage(req, res, episode.thumbnail_path);
  });

  // Progress-aware "best" poster for a series — mirrors the dashboard card logic
  // (resolveDisplayPoster: current season's poster, falling back to the series poster).
  router.get('/poster/series/:id', (req, res) => {
    const series = seriesQ.getSeriesById(db, Number(req.params.id));
    if (!series) {
      res.status(404).end();
      return;
    }
    const pointer = getSeriesProgressPointer(db, series.id);
    const posterPath = seriesQ.resolveDisplayPoster(db, series, pointer);
    if (!posterPath) {
      res.status(404).end();
      return;
    }
    serveImage(req, res, posterPath);
  });

  // A specific season's own poster (falling back to the series poster) — used on the
  // series detail header, matching the desktop view's same fallback.
  router.get('/poster/season/:id', (req, res) => {
    const season = seasonsQ.getSeasonById(db, Number(req.params.id));
    if (!season) {
      res.status(404).end();
      return;
    }
    const series = seriesQ.getSeriesById(db, season.series_id);
    const posterPath = season.poster_path || (series && series.poster_path);
    if (!posterPath) {
      res.status(404).end();
      return;
    }
    serveImage(req, res, posterPath);
  });

  return router;
}

module.exports = { buildApiRouter, buildMediaRouter };
