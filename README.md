<p align="center">
  <img src="assets/icon.png" width="120" alt="Raïlgun icon">
</p>

<h1 align="center">Raïlgun</h1>

<p align="center">
  A self-hosted, streaming-site-style dashboard for tracking your own video library.<br>
  Built for anime — works for anything: TV shows, home videos, seminars, whatever you've got organized in folders.
</p>

---

## What it is

Raïlgun turns a folder of video files into a local Netflix/Crunchyroll-style app: series cards, season/episode grids, poster art, synopses, a "Continue Watching" row, and real watch-progress tracking — all running on your own machine, against your own files, with no account and no cloud involved.

Playback goes through [MPV](https://mpv.io/), so you get proper subtitle rendering, hardware decoding, and every codec MPV supports. A companion Lua script reports playback position back to the app in real time, so progress tracking works exactly like a streaming site without Raïlgun needing to touch the player itself.

Optionally, Raïlgun can also serve your library to your phone over your home network — same library, same watch progress, a browser-based player with its own custom controls, multi-audio-track selection, and full ASS/SSA subtitle rendering (positioning, styling, karaoke — not just plain WebVTT text).

Although it grew out of tracking anime, nothing about it is anime-specific. Point it at any folder of video files organized into series/seasons (or even just loose episodes) and it works the same way for TV shows, documentaries, home video collections, or anything else you'd rather browse than dig through a file explorer for.

## Features

- **Automatic library scanning** — drop video files in folders, Raïlgun figures out series/season structure and episode order on its own (see [SETUP.md](SETUP.md) for the conventions it looks for)
- **Real watch-progress tracking** via MPV integration — unwatched / in-progress / watched, resume-from-last-position, "Continue Watching" row
- **Poster art & synopses** — drop a `poster.jpg`/`cover.png` or `synopsis.txt` in a folder and Raïlgun picks it up; falls back to generated placeholder art otherwise
- **Manual overrides** — episode reordering, episode number overrides, hiding specials/OVAs you don't want cluttering a season, rewatch-from-start
- **Remote/mobile access** — optional built-in server lets your phone stream the same library over LAN, with:
  - Multi-audio-track selection (dual-audio releases just work — pick the track you want, not whichever happens to be first in the file)
  - Full ASS/SSA subtitle rendering client-side via [libass](https://github.com/libass/libass) (WASM), preserving positioning, styling, and karaoke timing — not the flattened, generic look you get from WebVTT conversion
  - On-demand transcoding (NVENC-accelerated where available) for anything your phone's browser can't play natively, cached and auto-evicted
  - A custom mobile player: gesture-based seeking (double-tap / hold-to-seek), MKV chapter detection with skip-intro/skip-outro buttons, and a next-episode button
  - Single shared access token, no accounts — LAN-only by design (see [ADR-0001](docs/adr/0001-remote-mobile-access.md))

## Requirements

- Windows (current packaging target — NSIS installer + portable build)
- [MPV](https://mpv.io/) installed separately — Raïlgun launches it as an external process, it isn't bundled
- [ffmpeg](https://ffmpeg.org/) — optional, only used for episode thumbnails and remote-access transcoding; the app works fine without it

## Getting started

See **[SETUP.md](SETUP.md)** for installation, first-run configuration (library folder, MPV, remote access), and the library folder conventions the scanner expects.

## Architecture notes

Design decisions and their reasoning live in `docs/adr/` as lightweight ADRs:

- [ADR-0001 — Remote/mobile access over LAN](docs/adr/0001-remote-mobile-access.md)
- [ADR-0002 — Selectable audio tracks + libass-rendered subtitles](docs/adr/0002-audio-tracks-and-ass-subtitles.md)

## Tech stack

Electron · SQLite (`better-sqlite3`) · Express (remote server) · MPV + Lua (playback/progress) · ffmpeg (thumbnails/transcoding) · `@jellyfin/libass-wasm` (client-side ASS subtitle rendering)

## License

[MIT](LICENSE)
