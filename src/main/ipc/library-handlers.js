const { app } = require('electron');
const settingsQ = require('../db/queries/settings');
const episodesQ = require('../db/queries/episodes');
const { scanLibrary } = require('../library-scanner/scanner');
const { reconcileLibrary } = require('../library-scanner/reconcile');

module.exports = function registerLibraryHandlers({ db, handle, thumbnailQueue }) {
  handle('library:rescan', () => {
    const settings = settingsQ.getSettings(db);
    // Always exclude this app's own install directory — it can live inside the scanned
    // library root, and its node_modules is not anime content (see scanner.js).
    const scanResult = scanLibrary(settings.library_root_path, [app.getAppPath()]);
    const summary = reconcileLibrary(db, scanResult);
    if (thumbnailQueue) {
      thumbnailQueue.enqueueMany(episodesQ.getEpisodesMissingThumbnails(db));
    }
    return summary;
  });
};
