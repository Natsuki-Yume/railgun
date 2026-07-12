-- track-progress.lua v1
--
-- Writes the currently playing file's absolute path, position, and duration to a small
-- JSON "mailbox" file that LocalAnimeTracker watches on the app side, so the app can
-- track watched/started/unwatched state per episode without touching mpv's own
-- watch_later cache (which does not reliably retain a reverse path mapping).
--
-- Installed by the app into mpv's scripts folder; do not edit the installed copy
-- directly, it gets overwritten on update — edit the source in the app's repo instead.

local OUTPUT_PATH = nil
do
  local localappdata = os.getenv('LOCALAPPDATA')
  if localappdata then
    OUTPUT_PATH = localappdata .. '\\LocalAnimeTracker\\mpv-progress.json'
  end
end

-- Fallback state, refreshed whenever live values are available. Needed because mpv
-- reports time-pos as nil by the time end-file/shutdown fire (confirmed by testing
-- against real playback) — without this, those two handlers would silently no-op and
-- the app would only ever see the last periodic tick's position, up to 5s stale. That's
-- usually harmless, but right at natural episode completion it can matter: if playback
-- reaches EOF between two 5s ticks, the last tick's position might sit just under the
-- 90%-watched threshold, so the app would never see the episode cross into "watched".
local last = { path = nil, duration = nil, position = nil }

local function json_escape(str)
  str = str:gsub('\\', '\\\\')
  str = str:gsub('"', '\\"')
  str = str:gsub('\n', ' ')
  str = str:gsub('\r', '')
  return str
end

local function iso_now()
  return os.date('!%Y-%m-%dT%H:%M:%SZ')
end

-- forced_position lets end-file's eof case report the file as fully watched (position =
-- duration) even though time-pos itself has already gone nil by the time the event fires.
local function write_snapshot(reason, forced_position)
  if not OUTPUT_PATH then return end

  local path = mp.get_property('path') or last.path
  local duration = mp.get_property_number('duration') or last.duration
  local live_position = mp.get_property_number('time-pos')
  local position = forced_position or live_position or last.position

  if live_position then last.position = live_position end
  if not path or not position then return end

  local json = string.format(
    '{"path":"%s","position_seconds":%.3f,"duration_seconds":%s,"written_at":"%s","reason":"%s"}',
    json_escape(path),
    position,
    duration and string.format('%.3f', duration) or 'null',
    iso_now(),
    reason
  )

  local tmp_path = OUTPUT_PATH .. '.tmp'
  local f = io.open(tmp_path, 'w')
  if not f then return end
  f:write(json)
  f:close()

  -- Windows os.rename does not atomically replace an existing target (unlike POSIX) —
  -- remove it first. This leaves a brief window where OUTPUT_PATH doesn't exist; the
  -- app-side watcher tolerates a missing/unparsable file by just waiting for the next event.
  os.remove(OUTPUT_PATH)
  os.rename(tmp_path, OUTPUT_PATH)
end

mp.register_event('file-loaded', function()
  last.path = mp.get_property('path')
  last.duration = mp.get_property_number('duration')
  last.position = nil
  write_snapshot('file-loaded')
end)

-- Covers the common case: quitting or switching files mid-episode.
mp.add_periodic_timer(5, function()
  write_snapshot('periodic')
end)

-- Fires before the next file-loaded on playlist auto-advance (this app's mpv.conf uses
-- autocreate-playlist + loop-playlist=inf), giving the outgoing episode a clean final write.
mp.register_event('end-file', function(event)
  if event and event.reason == 'eof' then
    -- Played through to the end: time-pos is already nil, but eof means fully watched.
    -- Also updates last.position, not just this write — mpv fires shutdown right after
    -- end-file on quit, and shutdown's own write falls back to last.position; without
    -- this it would immediately clobber the correct "fully watched" value with the
    -- stale, still-mid-playback position from the last periodic tick.
    last.position = last.duration
    write_snapshot('end-file-eof', last.duration)
  else
    write_snapshot('end-file')
  end
end)

-- Catches a mid-episode quit the periodic timer's 5s cadence might have just missed.
mp.register_event('shutdown', function()
  write_snapshot('shutdown')
end)
