const { app } = require('electron');
const { getDb } = require('../src/main/db/db');
const { scanLibrary } = require('../src/main/library-scanner/scanner');
const { reconcileLibrary } = require('../src/main/library-scanner/reconcile');
const settingsQ = require('../src/main/db/queries/settings');

app.whenReady().then(() => {
  try {
    const db = getDb();
    const settings = settingsQ.getSettings(db);
    const scanResult = scanLibrary(settings.library_root_path, [app.getAppPath()]);
    const summary = reconcileLibrary(db, scanResult);
    console.log('Seeded real library DB. Summary:', summary);
    console.log('SEED_OK');
    app.exit(0);
  } catch (err) {
    console.error('SEED_FAIL', err);
    app.exit(1);
  }
});
