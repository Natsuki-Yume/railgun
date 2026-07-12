const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

process.env.LOCALAPPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-ipccheck-'));

const { getDb } = require('../src/main/db/db');
const { registerIpcHandlers } = require('../src/main/ipc');
const seriesQ = require('../src/main/db/queries/series');
const seasonsQ = require('../src/main/db/queries/seasons');
const episodesQ = require('../src/main/db/queries/episodes');

app.whenReady().then(async () => {
  try {
    const db = getDb();

    const series = seriesQ.insertSeries(db, { folder_path: 'X:\\Fake\\Barakamon', display_name: 'Barakamon' });
    const season = seasonsQ.insertSeason(db, {
      series_id: series.id,
      folder_path: 'X:\\Fake\\Barakamon',
      display_name: 'Barakamon',
      sort_order: 0,
    });
    seriesQ.setCurrentSeason(db, series.id, season.id);
    episodesQ.insertEpisode(db, {
      season_id: season.id,
      file_path: 'X:\\Fake\\Barakamon\\ep01.mp4',
      display_name: 'ep01.mp4',
      episode_number_detected: 1,
      sort_order: 0,
    });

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
    await new Promise((r) => setTimeout(r, 500));
    const text = await win.webContents.executeJavaScript('document.getElementById("debug-output").textContent');
    console.log('RENDERER DUMP:\n', text);
    console.log('IPCCHECK_OK');
    app.exit(0);
  } catch (err) {
    console.error('IPCCHECK_FAIL', err);
    app.exit(1);
  }
});
