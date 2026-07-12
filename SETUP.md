# Setup guide

## 1. Prerequisites

| Requirement | Needed for | Notes |
|---|---|---|
| Windows | Running the app | Current build targets are Windows-only (NSIS installer + portable exe) |
| [MPV](https://mpv.io/) | Playing anything at all | Install separately, then point Settings → MPV player at `mpv.exe`. Not bundled. |
| [ffmpeg](https://ffmpeg.org/) | Episode thumbnails, remote-access transcoding | Optional. Without it you still get the full app, just placeholder art instead of thumbnails, and remote streaming falls back to serving the original file as-is. |
| Node.js + a C++ build toolchain | Only if running/building from source | `better-sqlite3` is a native module; `npm install` triggers a rebuild (`electron-rebuild`) that needs a working C++ compiler (e.g. Visual Studio Build Tools) and Python available on PATH. |

If you just want to run the packaged app, grab the installer or portable build from Releases and skip straight to [section 3](#3-first-run-configuration) — you only need MPV (and optionally ffmpeg) installed on the system.

## 2. Running from source

```bash
npm install     # triggers a native rebuild of better-sqlite3 for Electron's ABI — needs a C++ toolchain, see above
npm start        # launches the app via electronmon (auto-restarts on file changes)
```

To build a distributable installer:

```bash
npm run dist     # electron-builder — outputs an NSIS installer and a portable .exe to dist/
```

## 3. First-run configuration

There's no setup wizard — everything is configured from **Settings**, and the app does nothing until you point it at a library.

### Library folder

Settings → Library → Browse, pick the root folder that contains your series. Click **Rescan** any time you add/remove/rename files — Raïlgun reports how many episodes were added, relinked (matched to an existing DB entry after a rename/move), or are now missing.

See [Library folder conventions](#4-library-folder-conventions) below for how to organize files so the scanner reads them the way you expect.

### MPV

Settings → MPV player → Browse, point it at your `mpv.exe`. Then click **Install script** — this copies the bundled Lua script into MPV's `scripts/` folder, which is what reports playback position back to Raïlgun in real time. **Restart MPV** (close any open instance) after installing the script for it to take effect.

Without this script installed, playback still works but progress won't be tracked.

### Thumbnails (optional)

Settings → Episode thumbnails → point it at `ffmpeg.exe`, or leave it blank if `ffmpeg` is already on your system PATH (Raïlgun checks PATH automatically as a fallback). Use **Regenerate** if you change this after thumbnails have already been generated with placeholder art.

### Remote / mobile access (optional)

Settings → Remote access → check the enable box, pick a port (or leave the default). Once enabled, Settings lists every LAN URL your phone could use, each with the access token already embedded — just open one of those exact URLs in your phone's browser while it's on the same Wi-Fi/LAN as this machine.

There are no accounts: one shared token gates the whole thing. If you ever want to cut off a previously-shared link (lost phone, etc.), hit **Regenerate token** — every URL with the old token stops working immediately.

This is LAN-only by design — nothing is exposed to the internet, and no port-forwarding step exists in this app (see [ADR-0001](docs/adr/0001-remote-mobile-access.md) for the reasoning). Don't forward the configured port on your router unless you specifically understand and accept the exposure that creates.

## 4. Library folder conventions

The scanner classifies folders automatically — there's no fixed required depth, but it follows a few consistent rules:

- A folder containing video files **directly** is treated as a **season**.
- A folder whose subfolders are themselves seasons is treated as a **series**.
- A folder whose subfolders are a mix of series (a franchise umbrella, e.g. `To Aru/` containing `Railgun/`, `Index/`, etc.) is treated as a non-trackable grouping — it won't show progress itself, but its child series will.
- A single-season show can just have its video files dropped directly into the series folder — you don't need to create an empty intermediate "Season 1" folder.

**Episode ordering** is inferred from filenames — it recognizes patterns like `S01E03`, `E03`, `- 03`, `Episode 03`, and similar, falling back to natural-sort order if nothing matches. If it gets an episode's number wrong, you can fix it manually per-series via **Manage seasons & episodes** without renaming the actual file.

**Poster art**: drop a `poster.jpg`, `cover.png`, `folder.jpg`, or similar (`.png`/`.jpg`/`.jpeg`/`.webp` all work) into a series or season folder and it'll be picked up on the next rescan. No image? You get generated placeholder art instead — not a broken thumbnail.

**Synopsis**: a plain `synopsis.txt` dropped into a season folder shows up on that season's detail page.

**Excluded from scanning**: `.git`, `node_modules`, `.vscode`, and any dot-prefixed folder.

## 5. Everyday use

- **Hiding clutter**: specials, OVAs, or seasons you don't want showing up can be hidden per-episode or per-season from the series detail view, without touching files on disk.
- **Rewatching**: "Rewatch from start" on a series/season resets its watch state back to unwatched — your actual files are untouched, this only affects tracked progress.
- **Continue Watching**: anything with progress between 10% and 85% watched shows up on the dashboard's Continue Watching row automatically.

## Troubleshooting

- **Playback does nothing / errors immediately** — check Settings → MPV player points at a real `mpv.exe`. Raïlgun refuses to launch playback if that path doesn't resolve.
- **Progress isn't being tracked** — reinstall the Lua script from Settings → MPV player → Install script, then fully close and reopen MPV (not just the current video — the whole player process).
- **No thumbnails** — either ffmpeg isn't configured/on PATH, or thumbnails just haven't generated yet (they queue in the background after a scan). Placeholder art is expected in the meantime, not a bug.
- **Phone can't load the remote URL** — confirm the phone is on the *same* LAN/Wi-Fi as this machine (not cellular data, not a guest network with client isolation enabled), and that you're using the exact URL (with token) shown in Settings.
