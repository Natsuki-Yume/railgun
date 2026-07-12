const { spawn } = require('child_process');

function playFile(mpvExePath, filePath) {
  const child = spawn(mpvExePath, [filePath], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}

module.exports = { playFile };
