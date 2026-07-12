const fs = require('fs');
const settingsQ = require('../db/queries/settings');
const episodesQ = require('../db/queries/episodes');
const { playFile } = require('../mpv-bridge/launcher');

module.exports = function registerPlaybackHandlers({ db, handle }) {
  handle('playback:play', (episodeId) => {
    const episode = episodesQ.getEpisodeById(db, episodeId);
    if (!episode) throw new Error('Episode not found: ' + episodeId);
    if (!fs.existsSync(episode.file_path)) {
      throw new Error('File not found on disk: ' + episode.file_path);
    }
    const settings = settingsQ.getSettings(db);
    if (!fs.existsSync(settings.mpv_exe_path)) {
      throw new Error('mpv.exe not found at: ' + settings.mpv_exe_path);
    }
    playFile(settings.mpv_exe_path, episode.file_path);
    return { launched: true };
  });
};
