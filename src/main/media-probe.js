const fs = require('fs');
const { spawnSync } = require('child_process');
const { deriveFfprobePath } = require('./thumbnails/generator');
const episodesQ = require('./db/queries/episodes');

// ASS/SSA carry positioning, per-line color/outline, fonts, and karaoke timing — real
// content for anime specifically (positioned "sign"/note subs distinct from dialogue), so
// they're served raw and rendered client-side with libass (@jellyfin/libass-wasm) instead of
// going through a lossy WebVTT conversion. Plain-text formats never had any of that to lose,
// so they keep going through the cheaper ffmpeg->WebVTT->native <track> path. Bitmap subs
// (PGS/VOBSUB/DVD) are images, not text, and can't be converted either way (would need OCR)
// — excluded.
const ASS_SUBTITLE_CODECS = new Set(['ass', 'ssa']);
const VTT_SUBTITLE_CODECS = new Set(['subrip', 'mov_text', 'webvtt']);

function renderModeFor(codec) {
  if (ASS_SUBTITLE_CODECS.has(codec)) return 'ass';
  if (VTT_SUBTITLE_CODECS.has(codec)) return 'vtt';
  return null;
}

// Chapter naming isn't standardized across fansub groups, so this is a heuristic, not a
// guarantee — matches common conventions ("OP", "OP1", "Opening", "ED2", "Ending", "Outro")
// seen in MKV chapter titles. A chapter that doesn't match either gets kind: null and simply
// never grows a skip button, rather than guessing wrong.
function chapterKindFor(title) {
  if (!title) return null;
  if (/^\s*(op|opening|intro)\b/i.test(title)) return 'intro';
  if (/^\s*(ed|ending|outro)\b/i.test(title)) return 'outro';
  return null;
}

// One ffprobe call per episode (cached in the DB afterwards, see episodes.js
// getProbedStreams/setProbedStreams) returning just enough to decide transcode
// compatibility and list extractable subtitle tracks.
function probeStreams(ffmpegPath, videoPath) {
  const ffprobePath = deriveFfprobePath(ffmpegPath);
  const result = spawnSync(ffprobePath, [
    '-v', 'error',
    '-show_entries', 'stream=index,codec_type,codec_name:stream_tags=language,title',
    '-show_chapters',
    '-of', 'json',
    videoPath,
  ]);
  if (result.status !== 0) return null;

  let parsed;
  try {
    parsed = JSON.parse(String(result.stdout));
  } catch (err) {
    return null;
  }

  const streams = parsed.streams || [];
  // MKV chapter markers (Matroska EditionEntry/ChapterAtom) — fansub encodes commonly split
  // an episode into named segments (prologue, OP, part A/B, ED, preview). ffprobe reports
  // start_time/end_time already normalized to decimal seconds, no time_base math needed.
  const chapters = (parsed.chapters || []).map((c) => ({
    start: Number(c.start_time),
    end: Number(c.end_time),
    title: (c.tags && c.tags.title) || null,
    kind: chapterKindFor(c.tags && c.tags.title),
  }));
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStreams = streams
    .filter((s) => s.codec_type === 'audio')
    .map((s) => ({
      index: s.index,
      codec: s.codec_name,
      language: (s.tags && s.tags.language) || null,
      title: (s.tags && s.tags.title) || null,
    }));
  const subtitles = streams
    .filter((s) => s.codec_type === 'subtitle')
    .map((s) => ({
      index: s.index,
      codec: s.codec_name,
      language: (s.tags && s.tags.language) || null,
      title: (s.tags && s.tags.title) || null,
      renderMode: renderModeFor(s.codec_name),
    }))
    .filter((s) => s.renderMode !== null);

  return {
    videoCodec: videoStream ? videoStream.codec_name : null,
    // Kept for existing single-track transcode-need checks that don't care which track —
    // always the first audio stream, same as the old audioStream-only behavior.
    audioCodec: audioStreams[0] ? audioStreams[0].codec : null,
    audioTracks: audioStreams,
    subtitles,
    chapters,
  };
}

// A cached row from before audioTracks/renderMode/chapters existed is missing them — treat
// it as stale and re-probe once (cheap, ffprobe is well under a second) rather than needing
// a DB migration to backfill every already-scanned episode.
function isFreshProbe(cached) {
  return (
    !!cached &&
    Array.isArray(cached.audioTracks) &&
    Array.isArray(cached.chapters) &&
    cached.subtitles.every((s) => 'renderMode' in s)
  );
}

// Cached in the DB (episodes.probed_streams) after the first successful probe — avoids
// re-spawning ffprobe on every playback request for an episode already probed once.
function getOrProbeStreams(db, ffmpegPath, episode) {
  const cached = episodesQ.getProbedStreams(db, episode.id);
  if (isFreshProbe(cached)) return cached;
  if (!ffmpegPath) return cached || null;

  const probed = probeStreams(ffmpegPath, episode.file_path);
  if (probed) episodesQ.setProbedStreams(db, episode.id, probed);
  return probed || cached || null;
}

// Extracts one text-based subtitle track and converts it to WebVTT (the only subtitle
// format <track> elements understand). Synchronous because it's fast for text subs
// (typically well under a second even for a full episode) — no need for the job-queue
// machinery the video transcode needs.
function extractSubtitleToVtt(ffmpegPath, videoPath, trackIndex, outputPath) {
  if (fs.existsSync(outputPath)) return true;
  const result = spawnSync(ffmpegPath, [
    '-y',
    '-i', videoPath,
    '-map', `0:${trackIndex}`,
    '-c:s', 'webvtt',
    outputPath,
  ]);
  return result.status === 0 && fs.existsSync(outputPath);
}

// ASS/SSA tracks are copied out verbatim (-c:s copy — a remux, not a re-encode) so every
// original style/position/karaoke tag survives byte-for-byte; the client renders it with
// libass (@jellyfin/libass-wasm) instead of relying on any conversion here.
function extractSubtitleToAss(ffmpegPath, videoPath, trackIndex, outputPath) {
  if (fs.existsSync(outputPath)) return true;
  const result = spawnSync(ffmpegPath, [
    '-y',
    '-i', videoPath,
    '-map', `0:${trackIndex}`,
    '-c:s', 'copy',
    outputPath,
  ]);
  return result.status === 0 && fs.existsSync(outputPath);
}

module.exports = { probeStreams, getOrProbeStreams, extractSubtitleToVtt, extractSubtitleToAss };
