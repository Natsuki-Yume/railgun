const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-pointer-'));

const { getDb } = require('../src/main/db/db');
const seriesQ = require('../src/main/db/queries/series');
const seasonsQ = require('../src/main/db/queries/seasons');
const episodesQ = require('../src/main/db/queries/episodes');
const { getSeriesProgressPointer, isSeriesFullyWatched } = require('../src/main/db/queries/series-progress');

app.whenReady().then(() => {
  try {
    const db = getDb();

    // Multi-season series: S1 has 3 eps, S2 has 3 eps (total 6).
    const series = seriesQ.insertSeries(db, { folder_path: 'X:\\Fake\\Show', display_name: 'Show' });
    const s1 = seasonsQ.insertSeason(db, { series_id: series.id, folder_path: 'X:\\Fake\\Show\\S1', display_name: 'S1', sort_order: 0 });
    const s2 = seasonsQ.insertSeason(db, { series_id: series.id, folder_path: 'X:\\Fake\\Show\\S2', display_name: 'S2', sort_order: 1 });

    const s1eps = [1, 2, 3].map((n) =>
      episodesQ.insertEpisode(db, { season_id: s1.id, file_path: `X:\\Fake\\Show\\S1\\e${n}.mp4`, display_name: `e${n}.mp4`, episode_number_detected: n, sort_order: n - 1 })
    );
    const s2eps = [1, 2, 3].map((n) =>
      episodesQ.insertEpisode(db, { season_id: s2.id, file_path: `X:\\Fake\\Show\\S2\\e${n}.mp4`, display_name: `e${n}.mp4`, episode_number_detected: n, sort_order: n - 1 })
    );

    function setState(ep, state, pos = 0, dur = 100) {
      episodesQ.updateProgress(db, ep.id, { position_seconds: pos, duration_seconds: dur, watch_state: state, last_watched_at: new Date().toISOString() });
    }

    // --- Test 1: none touched yet ---
    let p = getSeriesProgressPointer(db, series.id);
    console.log('1. none:', p.status, p.pointerEpisode === null);

    // --- Test 2: resume (S1E2 started) ---
    setState(s1eps[1], 'started', 40, 100);
    p = getSeriesProgressPointer(db, series.id);
    console.log('2. resume:', p.status, 'continuousPos=', p.continuousPosition, '(expect 2)', 'S/ep=', p.seasonNumber, p.positionInSeason, '(expect 1,2)');

    // --- Test 3: upNext (S1E1 and S1E2 watched, S1E3 not started) ---
    setState(s1eps[0], 'watched', 100, 100);
    setState(s1eps[1], 'watched', 100, 100);
    p = getSeriesProgressPointer(db, series.id);
    console.log('3. upNext:', p.status, 'continuousPos=', p.continuousPosition, '(expect 3)', 'S/ep=', p.seasonNumber, p.positionInSeason, '(expect 1,3)');

    // --- Test 4: upNext crossing a season boundary (all S1 watched, S2 untouched) ---
    setState(s1eps[2], 'watched', 100, 100);
    p = getSeriesProgressPointer(db, series.id);
    console.log('4. upNext across season boundary:', p.status, 'continuousPos=', p.continuousPosition, '(expect 4)', 'S/ep=', p.seasonNumber, p.positionInSeason, '(expect 2,1)');

    // --- Test 5: resume deep in S2 (S2E2 started) -> continuousPos = 3(S1) + 2 = 5 ---
    setState(s2eps[0], 'watched', 100, 100);
    setState(s2eps[1], 'started', 20, 100);
    p = getSeriesProgressPointer(db, series.id);
    console.log('5. resume in S2:', p.status, 'continuousPos=', p.continuousPosition, '(expect 5)', 'S/ep=', p.seasonNumber, p.positionInSeason, '(expect 2,2)');

    // --- Test 6: caughtUp (everything watched, last episode is S2E3) ---
    setState(s2eps[1], 'watched', 100, 100);
    setState(s2eps[2], 'watched', 100, 100);
    p = getSeriesProgressPointer(db, series.id);
    console.log('6. caughtUp:', p.status, 'continuousPos=', p.continuousPosition, '(expect 6, same as total)', 'total=', p.totalEpisodes);
    console.log('   isSeriesFullyWatched:', isSeriesFullyWatched(db, series.id), '(expect true)');

    console.log('POINTERCHECK_OK');
    app.exit(0);
  } catch (err) {
    console.error('POINTERCHECK_FAIL', err);
    app.exit(1);
  }
});
