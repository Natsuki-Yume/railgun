const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Isolate this check from the real app data dir.
process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-dbcheck-'));

const { getDb } = require('../src/main/db/db');
const seriesQ = require('../src/main/db/queries/series');
const seasonsQ = require('../src/main/db/queries/seasons');
const episodesQ = require('../src/main/db/queries/episodes');
const settingsQ = require('../src/main/db/queries/settings');

app.whenReady().then(() => {
  try {
    const db = getDb();

    console.log('settings:', settingsQ.getSettings(db));

    const series = seriesQ.insertSeries(db, {
      folder_path: 'D:\\Videos\\Anime\\Barakamon',
      display_name: 'Barakamon',
    });
    const season = seasonsQ.insertSeason(db, {
      series_id: series.id,
      folder_path: 'D:\\Videos\\Anime\\Barakamon',
      display_name: 'Barakamon',
      sort_order: 0,
    });
    seriesQ.setCurrentSeason(db, series.id, season.id);

    const ep1 = episodesQ.insertEpisode(db, {
      season_id: season.id,
      file_path: 'D:\\Videos\\Anime\\Barakamon\\ep01.mp4',
      display_name: 'ep01.mp4',
      episode_number_detected: 1,
      sort_order: 0,
    });
    episodesQ.insertEpisode(db, {
      season_id: season.id,
      file_path: 'D:\\Videos\\Anime\\Barakamon\\ep02.mp4',
      display_name: 'ep02.mp4',
      episode_number_detected: 2,
      sort_order: 1,
    });

    episodesQ.updateProgress(db, ep1.id, {
      position_seconds: 120,
      duration_seconds: 1440,
      watch_state: 'started',
      last_watched_at: new Date().toISOString(),
    });

    console.log('listSeries:', seriesQ.listSeries(db));
    console.log('continueWatching:', seriesQ.getContinueWatching(db));
    console.log('seasons:', seasonsQ.listSeasonsForSeries(db, series.id));
    console.log('episodes:', episodesQ.listEpisodesForSeason(db, season.id));
    console.log('lastEpisodeOfSeries:', episodesQ.getLastEpisodeOfSeries(db, series.id));

    console.log('DBCHECK_OK');
    app.exit(0);
  } catch (err) {
    console.error('DBCHECK_FAIL', err);
    app.exit(1);
  }
});
