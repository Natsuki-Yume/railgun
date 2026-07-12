const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const settingsQ = require('../db/queries/settings');

// Cached for the process lifetime: undefined = not probed yet, null = probed, not found.
let cachedFfmpegPath;

function probeFfmpeg(candidatePath) {
  try {
    const result = spawnSync(candidatePath, ['-version'], { stdio: 'ignore' });
    return result.status === 0;
  } catch (err) {
    return false;
  }
}

// Returns a usable ffmpeg path, or null if none found. Checks the configured setting
// first, then falls back to bare "ffmpeg" (relies on PATH). Never throws — thumbnails are
// an optional enhancement, not a required dependency.
function findFfmpeg(db) {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;

  const settings = settingsQ.getSettings(db);
  if (settings.ffmpeg_exe_path && probeFfmpeg(settings.ffmpeg_exe_path)) {
    cachedFfmpegPath = settings.ffmpeg_exe_path;
    return cachedFfmpegPath;
  }

  if (probeFfmpeg('ffmpeg')) {
    cachedFfmpegPath = 'ffmpeg';
    return cachedFfmpegPath;
  }

  cachedFfmpegPath = null;
  return null;
}

// Call after the user changes the ffmpeg path in Settings, so the next findFfmpeg() call
// re-probes instead of reusing a stale cached result.
function resetFfmpegCache() {
  cachedFfmpegPath = undefined;
}

// ffmpeg and ffprobe are shipped side by side by every distribution (winget's Gyan.FFmpeg
// included) — swap the executable name in whatever path/command findFfmpeg resolved to.
function deriveFfprobePath(ffmpegPath) {
  const base = path.basename(ffmpegPath).toLowerCase();
  if (base.includes('ffmpeg')) {
    return path.join(path.dirname(ffmpegPath), path.basename(ffmpegPath).replace(/ffmpeg/i, 'ffprobe'));
  }
  return 'ffprobe';
}

// Returns the video's duration in seconds, or null if ffprobe isn't available/fails.
function probeDuration(ffmpegPath, videoPath) {
  const ffprobePath = deriveFfprobePath(ffmpegPath);
  try {
    const result = spawnSync(ffprobePath, [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      videoPath,
    ]);
    if (result.status !== 0) return null;
    const seconds = parseFloat(String(result.stdout).trim());
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  } catch (err) {
    return null;
  }
}

// Extracts one representative frame from the episode. A fixed seek offset (e.g. always
// 60s in) lands inside the OP for every episode of a season, since the OP is identical
// frame-for-frame across episodes — that's why thumbnails for a whole series can end up
// looking the same. Seeking to a percentage of each file's own duration instead lands well
// past the OP and at a different position per episode, so frames actually differ. Falls
// back to a fixed offset (past typical OP+eyecatch length) if ffprobe isn't available.
function generateThumbnail(ffmpegPath, videoPath, outputPath) {
  return new Promise((resolve) => {
    function attempt(seekSeconds, isRetry) {
      const args = ['-ss', String(seekSeconds), '-i', videoPath, '-frames:v', '1', '-vf', 'scale=320:-1', '-y', outputPath];
      let proc;
      try {
        proc = spawn(ffmpegPath, args, { stdio: 'ignore' });
      } catch (err) {
        resolve(false);
        return;
      }
      proc.on('error', () => resolve(false));
      proc.on('exit', (code) => {
        const ok = code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0;
        if (ok) {
          resolve(true);
        } else if (!isRetry) {
          attempt(5, true);
        } else {
          resolve(false);
        }
      });
    }

    const duration = probeDuration(ffmpegPath, videoPath);
    const seekSeconds = duration && duration > 40 ? Math.min(duration * 0.3, duration - 5) : 150;
    attempt(seekSeconds, false);
  });
}

module.exports = { findFfmpeg, resetFfmpegCache, generateThumbnail, deriveFfprobePath };
