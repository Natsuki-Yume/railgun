CREATE TABLE app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  library_root_path TEXT NOT NULL DEFAULT 'D:\Videos\Anime',
  mpv_exe_path TEXT NOT NULL DEFAULT 'C:\Apps\MPV\mpv.exe',
  mpv_script_installed_version TEXT
);

INSERT INTO app_settings (id) VALUES (1);

CREATE TABLE series (
  id INTEGER PRIMARY KEY,
  folder_path TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  franchise_name TEXT,
  poster_path TEXT,
  current_season_id INTEGER REFERENCES seasons(id),
  rewatch_count INTEGER NOT NULL DEFAULT 0,
  fully_completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE seasons (
  id INTEGER PRIMARY KEY,
  series_id INTEGER NOT NULL REFERENCES series(id),
  folder_path TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  custom_name TEXT,
  poster_path TEXT,
  sort_order INTEGER NOT NULL,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_special INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE episodes (
  id INTEGER PRIMARY KEY,
  season_id INTEGER NOT NULL REFERENCES seasons(id),
  file_path TEXT NOT NULL UNIQUE,
  file_size INTEGER,
  display_name TEXT NOT NULL,
  episode_number_detected INTEGER,
  episode_number_override INTEGER,
  sort_order INTEGER NOT NULL,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_special INTEGER NOT NULL DEFAULT 0,
  is_missing INTEGER NOT NULL DEFAULT 0,
  duration_seconds REAL,
  position_seconds REAL NOT NULL DEFAULT 0,
  watch_state TEXT NOT NULL DEFAULT 'unwatched' CHECK (watch_state IN ('unwatched','started','watched')),
  last_watched_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_episodes_season ON episodes(season_id);
CREATE INDEX idx_seasons_series ON seasons(series_id);
