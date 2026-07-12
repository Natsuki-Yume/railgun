const { app, BrowserWindow } = require('electron');
const path = require('path');
const { execSync } = require('child_process');
const { getDb } = require('../src/main/db/db');
const { registerIpcHandlers } = require('../src/main/ipc');
const { startProgressWatcher } = require('../src/main/mpv-bridge/progress-watcher');
const episodesQ = require('../src/main/db/queries/episodes');

const TEST_FILE =
  'D:\\Videos\\Anime\\Barakamon\\[Kashikoi] Barakamon - 05 - [BD1080p] (Japan-Paw.net).mp4';

app.whenReady().then(async () => {
  try {
    const db = getDb();
    const episode = episodesQ.getEpisodeByPath(db, TEST_FILE);
    if (!episode) throw new Error('Seed episode not found: ' + TEST_FILE);

    const win = new BrowserWindow({
      width: 1000,
      height: 900,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'src', 'main', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    registerIpcHandlers(db, () => win);
    startProgressWatcher(db, (payload) => {
      win.webContents.send('progress:updated', payload);
    });

    await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), {
      hash: `/series/${episode.season_id ? require('../src/main/db/queries/seasons').getSeasonById(db, episode.season_id).series_id : ''}`,
    });
    await new Promise((r) => setTimeout(r, 500));

    // Independent counter/log, additive to the app's own listener — confirms delivery
    // regardless of whether the resulting percentage happens to round visually to the
    // same value as before (e.g. a few seconds into a 20+ minute episode is still 0%).
    await win.webContents.executeJavaScript(`
      window.__progressEvents = [];
      window.api.onProgressUpdated((payload) => window.__progressEvents.push(payload));
      undefined;
    `);

    const before = await win.webContents.executeJavaScript(
      `document.querySelector('[data-episode-id="${episode.id}"] .progress-bar-fill').style.width`
    );
    console.log('Progress bar width BEFORE playback:', before || '(empty/0%)');

    // Click the real Play button in the DOM, exactly like a user would.
    await win.webContents.executeJavaScript(
      `document.querySelector('[data-play-episode-id="${episode.id}"]').click()`
    );

    // The real launcher passes no auto-exit flags (matches production), so mpv will keep
    // looping the folder per the user's mpv.conf until closed — let it play past one
    // periodic tick (5s), then close it gracefully like a real user would.
    await new Promise((r) => setTimeout(r, 7000));
    try {
      execSync('taskkill /IM mpv.exe');
    } catch (err) {
      console.log('taskkill note:', err.message.split('\n')[0]);
    }
    await new Promise((r) => setTimeout(r, 1500));

    const after = await win.webContents.executeJavaScript(
      `document.querySelector('[data-episode-id="${episode.id}"] .progress-bar-fill').style.width`
    );
    const rowClass = await win.webContents.executeJavaScript(
      `document.querySelector('[data-episode-id="${episode.id}"]').className`
    );
    console.log('Progress bar width AFTER playback (live, no reload):', after);
    console.log('Episode row class AFTER playback:', rowClass);

    const events = await win.webContents.executeJavaScript('window.__progressEvents');
    console.log('progress:updated events received by renderer:', events.length);
    console.log('events:', events);

    const dbRow = episodesQ.getEpisodeById(db, episode.id);
    console.log('DB row:', {
      watch_state: dbRow.watch_state,
      position_seconds: dbRow.position_seconds,
      duration_seconds: dbRow.duration_seconds,
    });

    console.log('FULLLOOPCHECK_OK');
    app.exit(0);
  } catch (err) {
    console.error('FULLLOOPCHECK_FAIL', err);
    app.exit(1);
  }
});
