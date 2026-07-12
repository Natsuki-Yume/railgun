function unwrap(promise) {
  return promise.then((res) => {
    if (!res || res.ok !== true) {
      throw new Error((res && res.error) || 'Unknown error');
    }
    return res.data;
  });
}

export const api = {
  getSeriesList: () => unwrap(window.api.library.getSeriesList()),
  getContinueWatching: () => unwrap(window.api.library.getContinueWatching()),
  getSeriesDetail: (seriesId, opts) => unwrap(window.api.library.getSeriesDetail(seriesId, opts)),
  getSeasonEpisodes: (seasonId, opts) => unwrap(window.api.library.getSeasonEpisodes(seasonId, opts)),
  setCurrentSeason: (seriesId, seasonId) => unwrap(window.api.library.setCurrentSeason(seriesId, seasonId)),
  rescan: () => unwrap(window.api.library.rescan()),

  renameSeason: (seasonId, name) => unwrap(window.api.overrides.renameSeason(seasonId, name)),
  reorderSeasons: (seriesId, orderedSeasonIds) => unwrap(window.api.overrides.reorderSeasons(seriesId, orderedSeasonIds)),
  setSeasonHidden: (seasonId, hidden) => unwrap(window.api.overrides.setSeasonHidden(seasonId, hidden)),
  setEpisodeNumber: (episodeId, number) => unwrap(window.api.overrides.setEpisodeNumber(episodeId, number)),
  setEpisodeHidden: (episodeId, hidden) => unwrap(window.api.overrides.setEpisodeHidden(episodeId, hidden)),

  playEpisode: (episodeId) => unwrap(window.api.playback.play(episodeId)),

  adjustRewatch: (seriesId, delta) => unwrap(window.api.rewatch.adjust(seriesId, delta)),
  rewatchFromStart: (seriesId, opts) => unwrap(window.api.rewatch.fromStart(seriesId, opts)),

  getSettings: () => unwrap(window.api.settings.get()),
  setSettings: (partial) => unwrap(window.api.settings.set(partial)),
  browseForMpvExe: () => unwrap(window.api.settings.browseForMpvExe()),
  browseForLibraryRoot: () => unwrap(window.api.settings.browseForLibraryRoot()),
  browseForFfmpegExe: () => unwrap(window.api.settings.browseForFfmpegExe()),

  getMpvScriptStatus: () => unwrap(window.api.mpvScript.getStatus()),
  installMpvScript: () => unwrap(window.api.mpvScript.install()),

  getThumbnailStatus: () => unwrap(window.api.thumbnails.getStatus()),
  recheckThumbnailStatus: () => unwrap(window.api.thumbnails.recheck()),
  regenerateAllThumbnails: () => unwrap(window.api.thumbnails.regenerateAll()),

  getRemoteServerInfo: () => unwrap(window.api.remoteServer.getInfo()),
  setRemoteServerEnabled: (enabled) => unwrap(window.api.remoteServer.setEnabled(enabled)),
  setRemoteServerPort: (port) => unwrap(window.api.remoteServer.setPort(port)),
  regenerateRemoteServerToken: () => unwrap(window.api.remoteServer.regenerateToken()),
  clearTranscodeCache: () => unwrap(window.api.remoteServer.clearTranscodeCache()),

  onProgressUpdated: (callback) => window.api.onProgressUpdated(callback),
  onThumbnailReady: (callback) => window.api.onThumbnailReady(callback),
};
