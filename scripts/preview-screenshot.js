const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const { getDb } = require('../src/main/db/db');
const { registerIpcHandlers } = require('../src/main/ipc');
const seriesQ = require('../src/main/db/queries/series');

const route = process.argv[2] || '#/dashboard';
const outFile = process.argv[3] || path.join(__dirname, '..', 'scratch-dashboard.png');

app.whenReady().then(async () => {
  try {
    const db = getDb();

    const win = new BrowserWindow({
      width: 1280,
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

    const hashWithoutPound = route.startsWith('#') ? route.slice(1) : route;
    await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), {
      hash: hashWithoutPound,
    });
    await new Promise((r) => setTimeout(r, 700));

    const image = await win.webContents.capturePage();
    fs.writeFileSync(outFile, image.toPNG());
    console.log('Saved screenshot to', outFile);
    console.log('PREVIEW_OK');
    app.exit(0);
  } catch (err) {
    console.error('PREVIEW_FAIL', err);
    app.exit(1);
  }
});
