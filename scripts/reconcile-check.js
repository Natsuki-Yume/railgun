const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-reconcile-'));

const { getDb } = require('../src/main/db/db');
const { scanLibrary } = require('../src/main/library-scanner/scanner');
const { reconcileLibrary } = require('../src/main/library-scanner/reconcile');
const episodesQ = require('../src/main/db/queries/episodes');
const seasonsQ = require('../src/main/db/queries/seasons');
const seriesQ = require('../src/main/db/queries/series');

const testRoot = path.join(os.tmpdir(), 'lat-scan-test');

app.whenReady().then(() => {
  try {
    const db = getDb();
    const root = fs.existsSync(testRoot) ? testRoot : process.argv[2];
    if (!root) throw new Error('test root not found: ' + testRoot);
    console.log('Using test root:', root);

    // --- Pass 1: initial scan ---
    let scanResult = scanLibrary(root, []);
    let summary = reconcileLibrary(db, scanResult);
    console.log('Pass 1 summary:', summary);

    let series = seriesQ.listSeries(db)[0];
    let season = seasonsQ.listSeasonsForSeries(db, series.id)[0];
    let episodes = episodesQ.listEpisodesForSeason(db, season.id);
    console.log('Episodes after pass 1:', episodes.map((e) => ({ n: e.display_name, missing: e.is_missing })));

    // Mark episode 01 as progressed, to confirm reconcile never touches progress.
    episodesQ.updateProgress(db, episodes[0].id, {
      position_seconds: 55,
      duration_seconds: 100,
      watch_state: 'started',
      last_watched_at: new Date().toISOString(),
    });

    // --- Pass 2: idempotent re-scan, nothing changed on disk ---
    scanResult = scanLibrary(root, []);
    summary = reconcileLibrary(db, scanResult);
    console.log('Pass 2 summary (should be all zero):', summary);
    episodes = episodesQ.listEpisodesForSeason(db, season.id);
    console.log(
      'Episode 01 progress preserved?',
      episodes.find((e) => e.id === episodes[0].id).position_seconds === 55
    );

    // --- Pass 3: delete episode 02's file (simulate removal) ---
    const seasonDir = path.join(root, 'Test Series', 'Season 1');
    const ep02Path = path.join(seasonDir, 'Test Series - 02.mkv');
    fs.unlinkSync(ep02Path);
    scanResult = scanLibrary(root, []);
    summary = reconcileLibrary(db, scanResult);
    console.log('Pass 3 summary (expect episodesMissing: 1):', summary);
    episodes = episodesQ.listEpisodesForSeason(db, season.id);
    console.log('Episodes after pass 3:', episodes.map((e) => ({ n: e.display_name, missing: e.is_missing })));

    // --- Pass 4: rename episode 03's file (simulate rename, same size) ---
    const ep03Old = path.join(seasonDir, 'Test Series - 03.mkv');
    const ep03New = path.join(seasonDir, 'Test Series - 03v2 [renamed].mkv');
    fs.renameSync(ep03Old, ep03New);
    scanResult = scanLibrary(root, []);
    summary = reconcileLibrary(db, scanResult);
    console.log('Pass 4 summary (expect episodesRelinked: 1):', summary);
    episodes = episodesQ.listEpisodesForSeason(db, season.id);
    console.log('Episodes after pass 4:', episodes.map((e) => ({ n: e.display_name, path: e.file_path, missing: e.is_missing })));

    console.log('RECONCILECHECK_OK');
    app.exit(0);
  } catch (err) {
    console.error('RECONCILECHECK_FAIL', err);
    app.exit(1);
  }
});
