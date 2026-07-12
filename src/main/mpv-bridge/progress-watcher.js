const fs = require('fs');
const chokidar = require('chokidar');
const { progressJsonPath } = require('../paths');
const { applyProgressSnapshot } = require('./resolver');

// Watches the mpv Lua script's progress "mailbox" file and applies each snapshot to the
// DB. Uses chokidar (not raw fs.watch, which is flaky on Windows for rename-based atomic
// writes) with awaitWriteFinish, plus its own short debounce on top since the Lua script's
// remove+rename can itself produce more than one filesystem event per logical write.
function startProgressWatcher(db, onUpdate) {
  const watcher = chokidar.watch(progressJsonPath, {
    awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
    ignoreInitial: false,
  });

  let debounceTimer = null;

  function handleFile() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      let raw;
      try {
        raw = fs.readFileSync(progressJsonPath, 'utf8');
      } catch (err) {
        return; // file briefly missing mid remove+rename — wait for the next event
      }

      let snapshot;
      try {
        snapshot = JSON.parse(raw);
      } catch (err) {
        return; // caught mid-write — wait for the next event
      }

      let result;
      try {
        result = applyProgressSnapshot(db, snapshot);
      } catch (err) {
        console.error('Failed to apply mpv progress snapshot:', err);
        return;
      }
      if (result && onUpdate) onUpdate(result);
    }, 300);
  }

  watcher.on('add', handleFile);
  watcher.on('change', handleFile);

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    watcher.close();
  };
}

module.exports = { startProgressWatcher };
