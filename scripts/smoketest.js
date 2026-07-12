const { app } = require('electron');
const Database = require('better-sqlite3');

app.whenReady().then(() => {
  try {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');
    db.prepare('INSERT INTO t (name) VALUES (?)').run('hello');
    const row = db.prepare('SELECT * FROM t WHERE id = 1').get();
    console.log('SMOKETEST_OK', JSON.stringify(row));
    db.close();
    app.exit(0);
  } catch (err) {
    console.error('SMOKETEST_FAIL', err);
    app.exit(1);
  }
});
