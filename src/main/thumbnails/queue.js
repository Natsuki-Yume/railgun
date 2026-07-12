const { findFfmpeg, generateThumbnail } = require('./generator');
const { ensureThumbnailsDir, thumbnailPathFor } = require('../paths');
const episodesQ = require('../db/queries/episodes');

const CONCURRENCY = 2;

// Simple in-memory FIFO, low-priority background thumbnail generation. Never blocks
// anything else in the app: if ffmpeg isn't available, enqueued items just sit idle
// (checked lazily on each pump — see below) rather than erroring or retrying loudly.
function createThumbnailQueue(db, onReady) {
  const pending = [];
  const queuedIds = new Set();
  let active = 0;
  let stopped = false;

  function enqueue(episode) {
    if (stopped) return;
    if (episode.thumbnail_path || episode.is_missing) return;
    if (queuedIds.has(episode.id)) return;
    queuedIds.add(episode.id);
    pending.push(episode);
    pump();
  }

  function enqueueMany(episodes) {
    episodes.forEach(enqueue);
  }

  // Jumps the given episodes to the front of the queue — used when the user actually
  // navigates to a series/season, so what's on screen gets a thumbnail long before the
  // general background backlog (which otherwise processes ~400 episodes in plain DB
  // order and could take several minutes to reach whatever the user is currently looking
  // at).
  function enqueuePriority(episodes) {
    if (stopped) return;
    // Iterate in reverse so unshifting preserves the given episodes' relative order at
    // the front of the queue.
    for (let i = episodes.length - 1; i >= 0; i--) {
      const episode = episodes[i];
      if (!episode || episode.thumbnail_path || episode.is_missing) continue;
      if (queuedIds.has(episode.id)) {
        const idx = pending.findIndex((e) => e.id === episode.id);
        if (idx > 0) {
          const [item] = pending.splice(idx, 1);
          pending.unshift(item);
        }
        continue;
      }
      queuedIds.add(episode.id);
      pending.unshift(episode);
    }
    pump();
  }

  async function pump() {
    if (stopped) return;
    if (active >= CONCURRENCY) return;
    if (pending.length === 0) return;

    // Checked on every pump (not just once) so plugging in ffmpeg after Settings picks
    // it up (which calls resetFfmpegCache) lets already-queued items start flowing
    // without needing an app restart.
    const ffmpegPath = findFfmpeg(db);
    if (!ffmpegPath) return;

    const episode = pending.shift();
    queuedIds.delete(episode.id);
    active++;

    try {
      ensureThumbnailsDir();
      const outputPath = thumbnailPathFor(episode.id);
      const ok = await generateThumbnail(ffmpegPath, episode.file_path, outputPath);
      if (ok) {
        episodesQ.setThumbnailPath(db, episode.id, outputPath);
        if (onReady) onReady({ episodeId: episode.id, thumbnailPath: outputPath });
      }
    } catch (err) {
      console.error('Thumbnail generation failed for', episode.file_path, err);
    } finally {
      active--;
      pump();
    }
  }

  function stop() {
    stopped = true;
    pending.length = 0;
    queuedIds.clear();
  }

  return { enqueue, enqueueMany, enqueuePriority, stop };
}

module.exports = { createThumbnailQueue };
