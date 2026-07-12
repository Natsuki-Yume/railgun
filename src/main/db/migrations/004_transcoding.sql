-- Caches one ffprobe pass per episode (video/audio codec + subtitle track list, as JSON)
-- so playback requests don't re-spawn ffprobe every time. Populated lazily on first play.
ALTER TABLE episodes ADD COLUMN probed_streams TEXT;
