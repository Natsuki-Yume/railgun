const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const {
  transcodedCacheDir,
  transcodedPathFor,
  transcodedPartPathFor,
  ensureTranscodedCacheDir,
} = require('../paths');
const episodesQ = require('../db/queries/episodes');
const { deriveFfprobePath } = require('../thumbnails/generator');
const settingsQ = require('../db/queries/settings');

// Codecs Chrome (the only mobile browser that matters here) plays natively. Anything else
// — most commonly HEVC video, or AC3/DTS/FLAC audio in anime rips — needs transcoding.
const COMPATIBLE_VIDEO_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1']);
const COMPATIBLE_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'vorbis']);

function needsVideoTranscode(codec) {
  return !codec || !COMPATIBLE_VIDEO_CODECS.has(codec);
}

function needsAudioTranscode(codec) {
  return !codec || !COMPATIBLE_AUDIO_CODECS.has(codec);
}

// Resolves a requested audio track index against the probe's track list, falling back to
// the first (default) track when no explicit index was requested or it doesn't match
// anything (e.g. a stale request against a re-probed file).
function resolveAudioTrack(probed, audioTrackIndex) {
  const tracks = (probed && probed.audioTracks) || [];
  if (audioTrackIndex == null) return tracks[0] || null;
  return tracks.find((t) => t.index === audioTrackIndex) || tracks[0] || null;
}

function isDefaultAudioTrack(probed, audioTrackIndex) {
  if (audioTrackIndex == null) return true;
  const first = probed && probed.audioTracks && probed.audioTracks[0];
  return !!first && first.index === audioTrackIndex;
}

// probed === null means ffprobe never ran (no ffmpeg configured) — best-effort passthrough
// rather than claiming a transcode we can't actually perform.
function needsTranscode(probed, audioTrackIndex) {
  if (!probed) return false;
  const track = resolveAudioTrack(probed, audioTrackIndex);
  const audioCodec = track ? track.codec : probed.audioCodec;
  return needsVideoTranscode(probed.videoCodec) || needsAudioTranscode(audioCodec);
}

// undefined = untested, true/false = confirmed by an actual encode attempt. Deliberately
// not probed with a synthetic dry run — the first real transcode job doubles as the probe,
// and a failure there is remembered so every subsequent episode skips straight to libx264
// instead of re-failing against nvenc one episode at a time.
let nvencAvailable;

const activeJobs = new Map(); // "episodeId:audioTrackIndex" -> job

function jobKey(episodeId, audioTrackIndex) {
  return `${episodeId}:${audioTrackIndex == null ? 'default' : audioTrackIndex}`;
}

function buildFfmpegArgs(episode, probed, outputPath, videoEncoder, audioTrack) {
  const videoArgs =
    videoEncoder === 'copy'
      ? ['-c:v', 'copy']
      : videoEncoder === 'nvenc'
      ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20'];
  const audioMap = audioTrack ? `0:${audioTrack.index}` : '0:a:0?';
  const audioCodec = audioTrack ? audioTrack.codec : probed.audioCodec;
  const audioArgs = needsAudioTranscode(audioCodec) ? ['-c:a', 'aac', '-b:a', '192k'] : ['-c:a', 'copy'];

  return [
    '-i', episode.file_path,
    '-map', '0:v:0',
    '-map', audioMap,
    ...videoArgs,
    ...audioArgs,
    // Subtitles are served separately (see routes.js /media/subtitle), not muxed into the
    // transcoded video.
    '-sn',
    // frag_keyframe+empty_moov: fragments append monotonically with no later rewrite of
    // earlier bytes (unlike +faststart, which rewrites the file's head at the very end —
    // that would corrupt whatever's already been progressively served to the phone mid-encode).
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    '-f', 'mp4',
    '-y',
    outputPath,
  ];
}

function startJob(ffmpegPath, episode, probed, audioTrackIndex) {
  ensureTranscodedCacheDir();
  const partPath = transcodedPartPathFor(episode.id, audioTrackIndex);
  const finalPath = transcodedPathFor(episode.id, audioTrackIndex);
  try {
    fs.unlinkSync(partPath);
  } catch (err) {
    /* no stale leftover, fine */
  }

  const audioTrack = resolveAudioTrack(probed, audioTrackIndex);
  const videoNeedsWork = needsVideoTranscode(probed.videoCodec);
  const tryNvenc = videoNeedsWork && nvencAvailable !== false;
  const encoder = !videoNeedsWork ? 'copy' : tryNvenc ? 'nvenc' : 'libx264';
  const args = buildFfmpegArgs(episode, probed, partPath, encoder, audioTrack);

  const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const job = { partPath, finalPath, done: false, error: null, process: proc };
  activeJobs.set(jobKey(episode.id, audioTrackIndex), job);

  let stderrTail = '';
  proc.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk).slice(-4000);
  });

  proc.on('error', (err) => {
    job.done = true;
    job.error = err;
    console.error(`Transcode job for episode ${episode.id} failed to start:`, err);
  });

  proc.on('exit', (code) => {
    if (job.error) return; // 'error' event already handled this job

    if (code === 0) {
      try {
        fs.renameSync(partPath, finalPath);
        if (tryNvenc) nvencAvailable = true;
        job.done = true;
      } catch (err) {
        job.done = true;
        job.error = err;
        console.error(`Transcode job for episode ${episode.id} finished but rename failed:`, err);
      }
      return;
    }

    try {
      fs.unlinkSync(partPath);
    } catch (err) {
      /* ignore */
    }

    if (tryNvenc) {
      console.warn(`NVENC transcode for episode ${episode.id} failed (code ${code}), falling back to libx264:`, stderrTail.slice(-300));
      nvencAvailable = false;
      activeJobs.delete(jobKey(episode.id, audioTrackIndex));
      startJob(ffmpegPath, episode, probed, audioTrackIndex); // retries once with libx264, re-registers itself
      return;
    }

    job.done = true;
    job.error = new Error(`ffmpeg exited with code ${code}: ${stderrTail.slice(-300)}`);
    console.error(`Transcode job for episode ${episode.id} failed:`, job.error.message);
  });

  return job;
}

// Returns { partPath, finalPath, done, error } — finalPath already existing on disk means
// a previously-completed cache hit, served directly (see routes.js) with no job at all.
// audioTrackIndex selects which audio track variant to build/serve (see paths.js
// transcodedPathFor) — omitted means the file's default/first track.
function getOrStartJob(ffmpegPath, episode, probed, audioTrackIndex) {
  const finalPath = transcodedPathFor(episode.id, audioTrackIndex);
  if (fs.existsSync(finalPath)) {
    return { partPath: null, finalPath, done: true, error: null };
  }

  const key = jobKey(episode.id, audioTrackIndex);
  const existing = activeJobs.get(key);
  if (existing) {
    if (existing.done && existing.error) {
      activeJobs.delete(key); // let this request's caller trigger a fresh attempt
    } else {
      return existing;
    }
  }
  return startJob(ffmpegPath, episode, probed, audioTrackIndex);
}

function killAllJobs() {
  for (const job of activeJobs.values()) {
    try {
      job.process.kill();
    } catch (err) {
      /* already gone */
    }
    try {
      if (job.partPath) fs.unlinkSync(job.partPath);
    } catch (err) {
      /* already gone */
    }
  }
  activeJobs.clear();
  clearAllEvictionTimers();
}

function clearTranscodeCache() {
  killAllJobs(); // also clears pending eviction timers
  try {
    for (const name of fs.readdirSync(transcodedCacheDir)) {
      fs.unlinkSync(path.join(transcodedCacheDir, name));
    }
  } catch (err) {
    /* dir doesn't exist yet, nothing to clear */
  }
}

// A 400GB library where most files need transcoding means the cache can't just grow
// forever — this reclaims space for episodes that are actually done being watched.
// "Done" = watch_state is 'watched' AND no progress ping has come in for a while (a fresh
// ping — even a "frozen, already watched" one from reopening the episode — reschedules the
// check rather than evicting, since that's evidence someone's still got it open).
const EVICTION_IDLE_MS = 10 * 60 * 1000; // 10 minutes since the last progress update
const pendingEvictions = new Map(); // episodeId -> Timeout

function checkAndEvict(db, episodeId) {
  pendingEvictions.delete(episodeId);

  const episode = episodesQ.getEpisodeById(db, episodeId);
  if (!episode) return;

  const idleMs = Date.now() - new Date(episode.updated_at).getTime();
  if (idleMs < EVICTION_IDLE_MS) {
    // A newer progress update landed since this timer was scheduled — still being watched.
    scheduleEvictionCheck(db, episodeId, EVICTION_IDLE_MS - idleMs);
    return;
  }

  if (episode.watch_state !== 'watched') return; // finished the debounce but never finished the episode

  evictAllVariants(episodeId);
}

// A watched episode may have more than one cached file — one per audio track someone
// actually picked (see transcodedPathFor's "-a<index>" suffix) — so eviction clears every
// variant for the episode, not just the default-track one.
const CACHE_FILENAME_RE = /^(\d+)(?:-a(\d+))?\.mp4(\.part)?$/;

function evictAllVariants(episodeId) {
  let names;
  try {
    names = fs.readdirSync(transcodedCacheDir);
  } catch (err) {
    return;
  }
  for (const name of names) {
    const match = CACHE_FILENAME_RE.exec(name);
    if (!match || Number(match[1]) !== episodeId) continue;
    try {
      fs.unlinkSync(path.join(transcodedCacheDir, name));
    } catch (err) {
      /* already gone */
    }
  }
}

// Called after every progress update (both the mpv/desktop path and the phone HTTP path —
// see main.js and remote-server/routes.js) so any episode that ends up 'watched' eventually
// gets its transcode cache reclaimed once nobody's actively on it anymore.
function scheduleEvictionCheck(db, episodeId, delayMs = EVICTION_IDLE_MS) {
  const existing = pendingEvictions.get(episodeId);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => checkAndEvict(db, episodeId), delayMs);
  if (timer.unref) timer.unref(); // don't hold the process open just for this
  pendingEvictions.set(episodeId, timer);
}

function clearAllEvictionTimers() {
  for (const timer of pendingEvictions.values()) clearTimeout(timer);
  pendingEvictions.clear();
}

// A .part file only gets renamed by the ffmpeg 'exit' handler in startJob() — if the
// parent process dies first (crash, force-quit, OS kill), that never runs even though
// ffmpeg itself may have completed cleanly. Only touches files that have been quiet for a
// few seconds (still-growing means something's still actively writing it — leave it alone
// rather than race a real in-progress job). "Valid" = ffprobe can read a duration back out
// of it, which a genuinely truncated/mid-fragment file generally can't.
function rescueIfComplete(db, episodeId, partPath, finalPath) {
  if (!Number.isFinite(episodeId)) return false;

  let stat;
  try {
    stat = fs.statSync(partPath);
  } catch (err) {
    return false;
  }
  if (Date.now() - stat.mtimeMs < 5000) return false;

  const ffmpegPath = settingsQ.getSettings(db).ffmpeg_exe_path;
  if (!ffmpegPath) return false;
  const ffprobePath = deriveFfprobePath(ffmpegPath);

  const result = spawnSync(ffprobePath, [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    partPath,
  ]);
  const duration = parseFloat(String(result.stdout).trim());
  if (result.status !== 0 || !Number.isFinite(duration) || duration <= 0) return false;

  try {
    fs.renameSync(partPath, finalPath);
    return true;
  } catch (err) {
    return false;
  }
}

// Run once at server startup: catches cache files that should've been evicted already but
// weren't (app closed/crashed before the debounce fired) instead of waiting on a progress
// ping that may never come for an episode nobody's going to reopen.
function sweepStaleCache(db) {
  ensureTranscodedCacheDir();
  let names;
  try {
    names = fs.readdirSync(transcodedCacheDir);
  } catch (err) {
    return;
  }

  for (const name of names) {
    const fullPath = path.join(transcodedCacheDir, name);
    const match = CACHE_FILENAME_RE.exec(name);
    if (!match) continue;
    const episodeId = Number(match[1]);
    const audioTrackIndex = match[2] != null ? Number(match[2]) : null;
    const isPart = !!match[3];

    if (isPart) {
      // A .part left over from last session is either (a) a job that was genuinely
      // mid-flight when the app died — junk, the next play request starts fresh — or
      // (b) ffmpeg actually finished but the parent process was killed (crash, force-quit,
      // OS kill) before the exit handler could rename it — a fully valid, playable file
      // just stuck under the wrong name. Losing (b) silently is a real bug: it happened for
      // real (see the 2026-07-11 incident this function was added in response to), so
      // rescue it if it's actually valid instead of discarding completed work.
      if (rescueIfComplete(db, episodeId, fullPath, transcodedPathFor(episodeId, audioTrackIndex))) continue;
      try {
        fs.unlinkSync(fullPath);
      } catch (err) {
        /* ignore */
      }
      continue;
    }

    const episode = episodesQ.getEpisodeById(db, episodeId);
    if (!episode) {
      try {
        fs.unlinkSync(fullPath); // orphaned — episode no longer exists
      } catch (err) {
        /* ignore */
      }
      continue;
    }

    if (episode.watch_state === 'watched') {
      checkAndEvict(db, episodeId); // deletes now if idle long enough, else reschedules
    }
  }
}

module.exports = {
  needsTranscode,
  needsVideoTranscode,
  needsAudioTranscode,
  resolveAudioTrack,
  isDefaultAudioTrack,
  getOrStartJob,
  killAllJobs,
  clearTranscodeCache,
  scheduleEvictionCheck,
  sweepStaleCache,
};
