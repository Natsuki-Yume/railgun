const { app } = require('electron');
const { spawn } = require('child_process');
const { getDb } = require('../src/main/db/db');
const { startProgressWatcher } = require('../src/main/mpv-bridge/progress-watcher');
const episodesQ = require('../src/main/db/queries/episodes');

const TEST_FILE =
  'D:\\Videos\\Anime\\Barakamon\\[Kashikoi] Barakamon - 03 - [BD1080p] (Japan-Paw.net).mp4';

app.whenReady().then(async () => {
  try {
    const db = getDb();
    const before = episodesQ.getEpisodeByPath(db, TEST_FILE);
    console.log('before:', before && {
      watch_state: before.watch_state,
      position_seconds: before.position_seconds,
    });

    let updatePayload = null;
    const stop = startProgressWatcher(db, (payload) => {
      console.log('onUpdate fired:', payload);
      updatePayload = payload;
    });

    const mpv = spawn(
      'C:\\Apps\\MPV\\mpv.exe',
      ['--autocreate-playlist=no', '--loop-playlist=no', '--keep-open=no', '--end=8', TEST_FILE],
      { stdio: 'ignore' }
    );
    await new Promise((resolve) => mpv.on('exit', resolve));

    // Let the watcher's debounce + chokidar settling catch the final write.
    await new Promise((r) => setTimeout(r, 1500));

    const after = episodesQ.getEpisodeByPath(db, TEST_FILE);
    console.log('after:', after && {
      watch_state: after.watch_state,
      position_seconds: after.position_seconds,
      duration_seconds: after.duration_seconds,
      last_watched_at: after.last_watched_at,
    });
    console.log('last onUpdate payload:', updatePayload);

    stop();
    console.log('WATCHERCHECK_OK');
    app.exit(0);
  } catch (err) {
    console.error('WATCHERCHECK_FAIL', err);
    app.exit(1);
  }
});
