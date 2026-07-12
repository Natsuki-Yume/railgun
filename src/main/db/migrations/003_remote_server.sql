ALTER TABLE app_settings ADD COLUMN remote_server_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE app_settings ADD COLUMN remote_server_port INTEGER NOT NULL DEFAULT 8420;
ALTER TABLE app_settings ADD COLUMN remote_server_token TEXT;
