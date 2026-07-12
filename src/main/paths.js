const path = require('path');
const fs = require('fs');
const os = require('os');

const appDataDir = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'LocalAnimeTracker'
);

const roamingMpvDir = path.join(
  process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
  'mpv'
);

const thumbnailsDir = path.join(appDataDir, 'thumbnails');
const transcodedCacheDir = path.join(appDataDir, 'transcoded-cache');
const vttCacheDir = path.join(appDataDir, 'vtt-cache');

function ensureAppDataDir() {
  fs.mkdirSync(appDataDir, { recursive: true });
  return appDataDir;
}

function ensureThumbnailsDir() {
  fs.mkdirSync(thumbnailsDir, { recursive: true });
  return thumbnailsDir;
}

function ensureTranscodedCacheDir() {
  fs.mkdirSync(transcodedCacheDir, { recursive: true });
  return transcodedCacheDir;
}

function ensureVttCacheDir() {
  fs.mkdirSync(vttCacheDir, { recursive: true });
  return vttCacheDir;
}

function thumbnailPathFor(episodeId) {
  return path.join(thumbnailsDir, `${episodeId}.jpg`);
}

// The ".part" (in-progress) path is what ffmpeg actually writes to; on successful exit
// it's renamed to the final path, an atomic signal that the cached transcode is complete
// and safe to serve with full Range/seek support (same remove+rename-for-atomicity idea as
// the mpv Lua script's progress mailbox file).
//
// audioTrackIndex is optional — omitting it (or passing the file's default/first audio
// track) keeps today's plain "<id>.mp4" filename so already-cached/rescued files stay valid.
// Only a non-default track selection gets the "-a<index>" suffix, since that's a distinct
// cached variant of the same episode.
function transcodedPathFor(episodeId, audioTrackIndex) {
  const suffix = audioTrackIndex != null ? `-a${audioTrackIndex}` : '';
  return path.join(transcodedCacheDir, `${episodeId}${suffix}.mp4`);
}

function transcodedPartPathFor(episodeId, audioTrackIndex) {
  return transcodedPathFor(episodeId, audioTrackIndex) + '.part';
}

function vttPathFor(episodeId, trackIndex) {
  return path.join(vttCacheDir, `${episodeId}-${trackIndex}.vtt`);
}

// Raw ASS/SSA extraction lives in the same cache dir as VTT — both are "subtitle cache",
// just different formats depending on the track's renderMode.
function assPathFor(episodeId, trackIndex) {
  return path.join(vttCacheDir, `${episodeId}-${trackIndex}.ass`);
}

module.exports = {
  appDataDir,
  dbPath: path.join(appDataDir, 'library.db'),
  progressJsonPath: path.join(appDataDir, 'mpv-progress.json'),
  mpvScriptsDir: path.join(roamingMpvDir, 'scripts'),
  mpvScriptTargetPath: path.join(roamingMpvDir, 'scripts', 'track-progress.lua'),
  thumbnailsDir,
  transcodedCacheDir,
  vttCacheDir,
  ensureAppDataDir,
  ensureThumbnailsDir,
  ensureTranscodedCacheDir,
  ensureVttCacheDir,
  thumbnailPathFor,
  transcodedPathFor,
  transcodedPartPathFor,
  vttPathFor,
  assPathFor,
};
