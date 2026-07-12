const { app, BrowserWindow } = require('electron');
const path = require('path');
const { execSync } = require('child_process');
const { getDb } = require('../src/main/db/db');
const { registerIpcHandlers } = require('../src/main/ipc');
const episodesQ = require('../src/main/db/queries/episodes');

const TEST_FILE =
  'D:\\Videos\\Anime\\Barakamon\\[Kashikoi] Barakamon - 04 - [BD1080p] (Japan-Paw.net).mp4';

app.whenReady().then(async () => {
  try {
    const db = getDb();
    const episode = episodesQ.getEpisodeByPath(db, TEST_FILE);
    if (!episode) throw new Error('Seed episode not found: ' + TEST_FILE);

    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'src', 'main', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    registerIpcHandlers(db, () => win);
    await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'));

    const result = await win.webContents.executeJavaScript(
      `window.api.playback.play(${episode.id})`
    );
    console.log('playback:play IPC result:', result);

    await new Promise((r) => setTimeout(r, 2000));
    const tasklist = execSync('tasklist /FI "IMAGENAME eq mpv.exe"').toString();
    const mpvRunning = /mpv\.exe/i.test(tasklist);
    console.log('mpv.exe running after IPC play call?', mpvRunning);

    if (mpvRunning) {
      execSync('taskkill /IM mpv.exe /F');
      console.log('Killed test mpv instance.');
    }

    console.log('PLAYBACKIPCCHECK_OK');
    app.exit(mpvRunning ? 0 : 1);
  } catch (err) {
    console.error('PLAYBACKIPCCHECK_FAIL', err);
    app.exit(1);
  }
});
