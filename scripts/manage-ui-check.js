const { app, BrowserWindow } = require('electron');
const path = require('path');
const { getDb } = require('../src/main/db/db');
const { registerIpcHandlers } = require('../src/main/ipc');
const seasonsQ = require('../src/main/db/queries/seasons');
const episodesQ = require('../src/main/db/queries/episodes');

app.whenReady().then(async () => {
  try {
    const db = getDb();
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
    await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), { hash: '/series/9' });
    await new Promise((r) => setTimeout(r, 500));

    await win.webContents.executeJavaScript(`document.querySelector('[data-action="toggle-manage"]').click(); undefined;`);
    await new Promise((r) => setTimeout(r, 500));

    const seasonsBefore = seasonsQ.listSeasonsForSeries(db, 9);
    console.log(
      'Seasons before:',
      seasonsBefore.map((s) => ({ id: s.id, name: s.custom_name || s.display_name, order: s.sort_order, hidden: s.is_hidden }))
    );

    const firstSeasonId = seasonsBefore[0].id;
    await win.webContents.executeJavaScript(`
      (() => {
        const input = document.querySelector('[data-manage-season-name="${firstSeasonId}"]');
        input.value = 'Renamed Season Test';
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })();
      undefined;
    `);
    await new Promise((r) => setTimeout(r, 300));
    console.log('After rename:', seasonsQ.getSeasonById(db, firstSeasonId).custom_name);

    const secondSeasonId = seasonsBefore[1].id;
    await win.webContents.executeJavaScript(
      `document.querySelector('[data-manage-season-up="${secondSeasonId}"]').click(); undefined;`
    );
    await new Promise((r) => setTimeout(r, 500));
    console.log(
      'Seasons after moving 2nd up:',
      seasonsQ.listSeasonsForSeries(db, 9).map((s) => ({ id: s.id, order: s.sort_order }))
    );

    const lastSeasonId = seasonsBefore[3].id;
    const wasHiddenBefore = seasonsQ.getSeasonById(db, lastSeasonId).is_hidden === 1;
    await win.webContents.executeJavaScript(
      `document.querySelector('[data-manage-season-hide="${lastSeasonId}"]').click(); undefined;`
    );
    await new Promise((r) => setTimeout(r, 500));
    const isHiddenAfter = seasonsQ.getSeasonById(db, lastSeasonId).is_hidden === 1;
    console.log('Season hidden toggled?', wasHiddenBefore, '->', isHiddenAfter);

    const eps = episodesQ.listEpisodesForSeason(db, firstSeasonId, { includeHidden: true });
    const firstEp = eps[0];
    await win.webContents.executeJavaScript(
      `document.querySelector('[data-manage-pick-season="${firstSeasonId}"]').click(); undefined;`
    );
    await new Promise((r) => setTimeout(r, 500));

    await win.webContents.executeJavaScript(`
      (() => {
        const input = document.querySelector('[data-manage-episode-number="${firstEp.id}"]');
        input.value = '99';
        input.dispatchEvent(new Event('change', { bubbles: true }));
      })();
      undefined;
    `);
    await new Promise((r) => setTimeout(r, 300));
    console.log('Episode number override:', episodesQ.getEpisodeById(db, firstEp.id).episode_number_override);

    await win.webContents.executeJavaScript(
      `document.querySelector('[data-manage-episode-hide="${firstEp.id}"]').click(); undefined;`
    );
    await new Promise((r) => setTimeout(r, 300));
    console.log('Episode hidden?', episodesQ.getEpisodeById(db, firstEp.id).is_hidden === 1);

    console.log('MANAGEUICHECK_OK');
    app.exit(0);
  } catch (err) {
    console.error('MANAGEUICHECK_FAIL', err);
    app.exit(1);
  }
});
