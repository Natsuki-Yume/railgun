const fs = require('fs');
const path = require('path');

const VIDEO_MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.mov': 'video/quicktime',
};

const IMAGE_MIME_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function mimeTypeFor(filePath, table, fallback) {
  return table[path.extname(filePath).toLowerCase()] || fallback;
}

// Serves a file with HTTP Range support, required for <video> seeking to work at all —
// without it the browser can only play from byte 0 and scrubbing does nothing.
function streamWithRangeSupport(req, res, filePath, mimeType) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    res.status(404).json({ error: 'File not found on disk' });
    return;
  }

  const fileSize = stat.size;
  const range = req.headers.range;

  if (!range) {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) {
    res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
    res.end();
    return;
  }

  const start = match[1] ? parseInt(match[1], 10) : fileSize - parseInt(match[2], 10);
  const end = match[2] && match[1] ? parseInt(match[2], 10) : fileSize - 1;
  const safeStart = Math.max(0, start);
  const safeEnd = Math.min(fileSize - 1, end);

  if (safeStart > safeEnd || safeStart >= fileSize) {
    res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
    res.end();
    return;
  }

  res.writeHead(206, {
    'Content-Range': `bytes ${safeStart}-${safeEnd}/${fileSize}`,
    'Accept-Ranges': 'bytes',
    'Content-Length': safeEnd - safeStart + 1,
    'Content-Type': mimeType,
  });
  fs.createReadStream(filePath, { start: safeStart, end: safeEnd }).pipe(res);
}

function serveVideo(req, res, filePath) {
  streamWithRangeSupport(req, res, filePath, mimeTypeFor(filePath, VIDEO_MIME_TYPES, 'application/octet-stream'));
}

const GROWING_FILE_POLL_MS = 150;

// Tails a file that's still being written by a concurrent ffmpeg transcode job, streaming
// each newly-appeared chunk to the client as it arrives. Deliberately sends no
// Content-Length or Accept-Ranges — an in-progress transcode has neither a known final size
// nor real byte-range seekability, and omitting those headers is what tells the browser not
// to attempt Range requests against it (it just plays sequentially, which matches "first
// play starts almost immediately" — full seeking only arrives once the file is complete and
// gets served by the normal Range-capable serveVideo() on a later request).
//
// getState() returns { done, error } for the underlying transcode job. On a genuine error
// the connection is destroyed rather than cleanly ended — res.end() sends a proper
// end-of-stream to the browser, which looks exactly like "this is the whole video" (a
// truncated stream silently presented as complete, which is worse than a visible error).
function serveGrowingFile(req, res, partPath, finalPath, mimeType, getState) {
  res.writeHead(200, { 'Content-Type': mimeType });

  let position = 0;
  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  // The .part -> final rename happens the instant ffmpeg exits successfully, which can
  // race our next poll — drain any bytes written between the last poll and that rename
  // from their new home instead of just ending short by however much was missed.
  function finishFromFinalPath() {
    fs.stat(finalPath, (err, stat) => {
      if (closed) return;
      if (!err && stat.size > position) {
        const start = position;
        position = stat.size;
        const chunk = fs.createReadStream(finalPath, { start, end: stat.size - 1 });
        chunk.on('data', (data) => res.write(data));
        chunk.on('end', () => res.end());
        chunk.on('error', () => res.end());
        return;
      }
      res.end();
    });
  }

  function pump() {
    if (closed) return;
    fs.stat(partPath, (err, stat) => {
      if (closed) return;
      const state = getState();

      if (err) {
        if (state.error) {
          res.destroy(state.error);
        } else if (state.done) {
          finishFromFinalPath();
        } else {
          setTimeout(pump, GROWING_FILE_POLL_MS);
        }
        return;
      }

      if (stat.size > position) {
        const start = position;
        const end = stat.size - 1;
        position = stat.size;
        const chunk = fs.createReadStream(partPath, { start, end });
        chunk.on('data', (data) => res.write(data));
        chunk.on('end', () => pump());
        chunk.on('error', (readErr) => res.destroy(readErr));
        return;
      }

      if (state.error) {
        res.destroy(state.error);
        return;
      }
      if (state.done) {
        finishFromFinalPath();
        return;
      }

      setTimeout(pump, GROWING_FILE_POLL_MS);
    });
  }

  pump();
}

function serveImage(req, res, filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    res.status(404).end();
    return;
  }
  res.writeHead(200, {
    'Content-Length': stat.size,
    'Content-Type': mimeTypeFor(filePath, IMAGE_MIME_TYPES, 'application/octet-stream'),
    'Cache-Control': 'private, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
}

module.exports = { serveVideo, serveImage, serveGrowingFile };
