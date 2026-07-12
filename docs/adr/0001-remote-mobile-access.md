# ADR-0001: Remote/mobile access over LAN

**Status:** Accepted
**Date:** 2026-07-10
**Deciders:** Natsuki-Yume

## Context

LocalAnimeTracker is a single-machine Electron app. Everything currently assumes one process boundary: the renderer talks to the main process exclusively through `ipcMain.handle`/`contextBridge` (`src/main/ipc/*`, `src/main/preload.js`, `src/renderer/js/api.js`), playback is delegated to an external MPV process (`src/main/mpv-bridge/launcher.js`), and watch progress flows back in through a Lua script (`src/lua/track-progress.lua`) that writes a JSON "mailbox" file which `progress-watcher.js` tails via chokidar and applies through `resolver.js`'s `applyProgressSnapshot`.

The goal: watch the same library from a phone's browser, on the home LAN, while the PC (and the Electron app) is running — with watch state and timestamps landing in the same `library.db` — without touching any of the above desktop/MPV flow.

Two structural facts shape the design:
1. All data access already goes through plain, framework-agnostic query modules (`src/main/db/queries/*`) that take a `db` handle as their first argument. They don't know about Electron or IPC.
2. Poster/thumbnail/video paths stored in the DB are arbitrary absolute paths on the user's disk (scanned from a configurable `library_root_path`), not files under a fixed public directory. Any HTTP file-serving must not become an arbitrary-file-read endpoint.

## Decision

Add an HTTP server that runs **inside the existing Electron main process**, started alongside `getDb()` in `main.js`, bound to the machine's LAN interface only. It:

- Reuses `src/main/db/queries/*` directly — no query logic duplicated.
- Exposes a REST API that mirrors the existing IPC channel list (`library:getSeriesList`, `getSeriesDetail`, etc.) at roughly 1:1, so the same shape of data the desktop renderer already consumes is what the phone gets.
- Serves video/poster/thumbnail bytes only by DB-known ID (`/media/episode/:id`, `/media/thumbnail/:id`, `/media/poster/:kind/:id`) — the path on disk is looked up server-side from the row, never accepted from the client. This closes the path-traversal risk entirely rather than trying to sanitize a client-supplied path.
- Streams video with HTTP `Range` support so seeking works.
- Requires a shared token (generated once, shown in Settings) on every request — a query param for `<video>`/`<img>` src (they can't set headers) and a header for JSON calls.
- Adds a new mobile-facing static page (new files, not a reuse-in-place of the desktop renderer) that posts playback position periodically, the same role the Lua script plays for MPV, but via `fetch`/`sendBeacon` against a new `/api/progress/:episodeId` endpoint that calls the same `computeWatchState` + `updateProgress` used by `resolver.js` today (that function gets extracted so both paths share it, not reimplemented).

The existing desktop app, MPV bridge, Lua script, and IPC handlers are not modified. The server and the desktop UI are two independent front doors onto the same `queries/*` + `library.db`.

## Options Considered

### Option A: HTTP server embedded in the Electron main process (chosen)

| Dimension | Assessment |
|---|---|
| Complexity | Low — one more module started from `main.js`, no new process lifecycle to manage |
| Cost | None (no infra) |
| Scalability | N/A — single user, LAN, personal use |
| Team familiarity | High — same Node/JS the rest of the app already uses |

**Pros:** Shares the already-open `better-sqlite3` handle (no second connection, no WAL cross-process contention to reason about beyond what SQLite already handles); starts/stops with the app the user already runs; trivially reuses every `queries/*` module by `require`.
**Cons:** Server is only reachable while the Electron app is actually running (acceptable — the ask was explicitly "while my PC is on", and the app is basically always the thing that's on).

### Option B: Fully separate standalone Node server process

**Pros:** Could run headless without the Electron window (e.g. as a service), decoupled crash domains.
**Cons:** Needs its own SQLite connection/lifecycle management, its own packaging/startup story (a second thing to install, configure, and keep running), and duplicates or awkwardly re-imports the same query modules across a process boundary. No benefit for a single-user personal app that's already fine running whenever the desktop app is open. Rejected: adds real operational surface for no gain here.

### Option C: No auth, trust the LAN entirely

**Pros:** Simplest possible implementation, one less thing to configure.
**Cons:** Any device on the home wifi (or a compromised IoT device, guest on the network, etc.) could browse the library, trigger a rescan, or worse, if a file-serving bug ever did leak path traversal. A shared token costs almost nothing to add and removes "anyone on my wifi" from the trust boundary. Rejected in favor of a lightweight shared-token model.

### Option D: Full user accounts / password hashing / sessions

**Pros:** Standard, extensible if this ever became multi-user.
**Cons:** Pure overkill for a single-user personal app — there is exactly one person who will ever use this. Rejected as premature complexity; revisit only if the app ever needs to serve more than one person.

### Option E: Reuse the desktop renderer's views as-is for the mobile page

**Pros:** Less new code.
**Cons:** The desktop views are built around `window.api.*` (IPC) and MPV-launch semantics (`playEpisode` spawns an external process and returns immediately — there's nothing to embed). The mobile page needs a `<video>` element as the actual player and a different progress-reporting loop, so the interaction model genuinely differs, not just the transport. Rejected the wholesale reuse; instead the new mobile `api.js` mirrors the desktop one's shape (same method names) so business logic in view code that doesn't care about playback mechanics can still be ported/shared later if desired, but is written fresh now.

## Trade-off Analysis

The central trade-off is Option A vs B (embedded vs standalone server). Given this is a single-user, LAN-only, "while my PC is on" use case, the operational cost of a second process (packaging, lifecycle, a second DB connection to reason about) buys nothing — there's no scenario here where the phone needs access while the desktop app is closed. If that requirement ever appears (e.g. "watch when the PC is asleep but a NAS is up"), that's a different ADR with a different constraint set, not a reason to over-build today.

For auth, the honest threat model is "someone else on my home wifi" and "a phone browser tab left logged in that someone else picks up" — a shared token defeats the first with near-zero cost, and isn't meant to defeat the second (there's no adversary model here that justifies full accounts). This is deliberately the minimum viable control, not defense-in-depth.

## Consequences

- Watching from the phone becomes possible without any change to the MPV/Lua/desktop path — the two front doors are additive, not a fork of the existing behavior.
- `computeWatchState` (currently private to `resolver.js`) becomes a shared utility so the "started/watched" threshold logic isn't duplicated between the Lua-driven path and the phone-driven path.
- New Settings fields (`remote_server_enabled`, `remote_server_port`, `remote_server_token`) and a migration to add them.
- New attack surface: an HTTP server on the LAN, even token-gated. Mitigated by binding to the LAN interface (not all interfaces blindly) and never accepting client-supplied filesystem paths.
- If the user later wants access from outside the home network, that's explicitly out of scope here — the recommended path (Tailscale or similar) is a separate, later decision, not something this server should grow port-forwarding support for.

## Update 2026-07-11 — transcoding + auto-eviction

Added on-demand transcoding (HEVC video / AC3-DTS-FLAC audio → H.264/AAC via ffmpeg, NVENC-first with a libx264 fallback) with disk caching, since most of the library needs it and the source library is 400GB+. Cache files are evicted automatically once an episode is marked `watched` and stays idle (no progress ping) for 10 minutes — keyed off the existing `episodes.updated_at` column rather than new tracking state. A startup sweep catches anything that should've been evicted but wasn't (app closed before the debounce fired) plus orphaned/stale files from a crash mid-transcode. This directly addresses the unbounded-disk-usage risk this ADR originally flagged as a follow-up.

## Action Items

1. [ ] Extract `computeWatchState` usage into a shared progress-application helper usable by both `resolver.js` and the new HTTP progress endpoint
2. [ ] Add migration for `remote_server_enabled` / `remote_server_port` / `remote_server_token` on `app_settings`
3. [ ] Build `src/main/remote-server/` (server bootstrap, route handlers wrapping `queries/*`, token middleware, ranged media streaming)
4. [ ] Build `src/mobile/` static client (views + `api.js` + a `<video>`-based player with periodic progress reporting)
5. [ ] Wire server start/stop into `main.js` alongside `getDb()`/`registerIpcHandlers`
6. [ ] Add a Settings UI panel to enable the server, show LAN URL + token
