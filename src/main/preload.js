const { contextBridge, ipcRenderer } = require('electron');

function invoke(channel) {
  return (...args) => ipcRenderer.invoke(channel, ...args);
}

contextBridge.exposeInMainWorld('api', {
  library: {
    getSeriesList: invoke('library:getSeriesList'),
    getContinueWatching: invoke('library:getContinueWatching'),
    getSeriesDetail: invoke('library:getSeriesDetail'),
    getSeasonEpisodes: invoke('library:getSeasonEpisodes'),
    setCurrentSeason: invoke('library:setCurrentSeason'),
    rescan: invoke('library:rescan'),
  },
  overrides: {
    renameSeason: invoke('overrides:renameSeason'),
    reorderSeasons: invoke('overrides:reorderSeasons'),
    setSeasonHidden: invoke('overrides:setSeasonHidden'),
    setEpisodeNumber: invoke('overrides:setEpisodeNumber'),
    setEpisodeHidden: invoke('overrides:setEpisodeHidden'),
  },
  playback: {
    play: invoke('playback:play'),
  },
  rewatch: {
    adjust: invoke('rewatch:adjust'),
    fromStart: invoke('rewatch:fromStart'),
  },
  settings: {
    get: invoke('settings:get'),
    set: invoke('settings:set'),
    browseForMpvExe: invoke('settings:browseForMpvExe'),
    browseForLibraryRoot: invoke('settings:browseForLibraryRoot'),
    browseForFfmpegExe: invoke('settings:browseForFfmpegExe'),
  },
  mpvScript: {
    getStatus: invoke('mpvScript:getStatus'),
    install: invoke('mpvScript:install'),
  },
  thumbnails: {
    getStatus: invoke('thumbnails:getStatus'),
    recheck: invoke('thumbnails:recheck'),
    regenerateAll: invoke('thumbnails:regenerateAll'),
  },
  remoteServer: {
    getInfo: invoke('remoteServer:getInfo'),
    setEnabled: invoke('remoteServer:setEnabled'),
    setPort: invoke('remoteServer:setPort'),
    regenerateToken: invoke('remoteServer:regenerateToken'),
    clearTranscodeCache: invoke('remoteServer:clearTranscodeCache'),
  },
  onProgressUpdated: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('progress:updated', listener);
    return () => ipcRenderer.removeListener('progress:updated', listener);
  },
  onThumbnailReady: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('thumbnail:ready', listener);
    return () => ipcRenderer.removeListener('thumbnail:ready', listener);
  },
});
