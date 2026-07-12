# ADR-0002: Selectable audio tracks + libass-rendered subtitles on the mobile client

**Status:** Accepted
**Date:** 2026-07-11
**Deciders:** Natsuki-Yume

## Context

Two gaps surfaced from using the phone player day-to-day (see ADR-0001 for the base remote-access architecture):

1. **Audio track is hardcoded.** `probeStreams()` (`src/main/media-probe.js`) only ever looked at `streams.find(s => s.codec_type === 'audio')` — the first audio stream — and the transcode mux in `transcode.js` hardcoded `-map 0:a:0?`. A dual-audio release (e.g. *To Aru Kagaku no Railgun* with JP raw + EN dub) always plays whichever track happens to be first in the file, with no way to switch and no indication a second track even exists.
2. **Subtitle styling is lost.** The existing pipeline converts every subtitle track to WebVTT via `ffmpeg -c:s webvtt` (`extractSubtitleToVtt`) and renders it with the native `<track kind="subtitles">` element. WebVTT can't represent ASS/SSA positioning, per-line color, or karaoke timing — ffmpeg's converter just flattens everything to plain centered-bottom text. For anime specifically this is a real semantic loss, not just a cosmetic one: fansubs routinely use positioned "sign" or "note" subtitles (background text translations, on-screen tooltips) that are meant to read as distinct from spoken dialogue. Once flattened to WebVTT, a positioned sign and a line of dialogue are visually identical, and the default browser CC styling (white-on-black box) is the only thing rendering either of them.

Burning subtitles into the video (hardcoding via `-vf subtitles=...` during transcode) would fix fidelity but makes them permanently un-toggleable and forces every file through a video transcode even when the codec itself is already Chrome-compatible. Writing custom WebVTT `STYLE`/`::cue` rules doesn't help either — the positioning and per-line style data is already gone by the time a track is WebVTT, so there's nothing to restyle back onto it.

## Decision

### Audio track selection

- `probeStreams()` now collects every audio stream (`audioTracks: [{index, codec, language, title}]`), not just the first.
- `GET /api/episodes/:id` returns `audioTracks` alongside the existing episode/season/series/subtitle payload.
- `GET /media/episode/:id` accepts an optional `?audioTrack=<streamIndex>` query param. Selecting a non-default track — or a track whose codec needs transcoding — routes through the same transcode-job machinery already built for codec compatibility (`getOrStartJob`), now parameterized by audio track index; selecting the default track on an already-compatible file keeps the existing zero-cost direct-passthrough path. Even a "no video/audio transcode needed" file gets a fast remux (`-c:v copy -c:a copy`, just re-selecting the stream) when a non-default track is explicitly requested, since Chrome doesn't expose a way to pick among a native multi-audio container's embedded tracks itself.
- Cache filenames gain an optional `-a<index>` suffix (`transcodedPathFor(episodeId, audioTrackIndex)` in `paths.js`) so multiple audio-track variants of the same episode can be cached side by side without colliding; the no-argument (default-track) case keeps today's exact filename scheme, so already-cached/rescued files stay valid.
- The mobile player shows a track picker (only rendered when there's more than one audio track) that reloads the video source with the new `audioTrack` param, reusing the same resume-position tracking already built for the error-retry path (see the 2026-07-11 truncated-playback fix).

### Subtitle rendering: libass in the browser, not WebVTT, for ASS/SSA tracks

- Subtitle tracks are now classified by `renderMode` instead of a single `vttConvertible` boolean:
  - `ass` / `ssa` → `renderMode: 'ass'` — served **raw** (`ffmpeg -c:s copy`, a lossless remux with zero re-encoding) and rendered client-side with **libass**, compiled to WebAssembly (`npm: @jellyfin/libass-wasm`, the "SubtitlesOctopus" project maintained by the Jellyfin team). This preserves positioning, per-line color/outline, fonts, and karaoke timing exactly as the fansubber authored them — the actual problem being solved. (See the 2026-07-11 update below for why this landed on `@jellyfin/libass-wasm` specifically rather than the first library tried.)
  - `subrip` / `mov_text` / `webvtt` → `renderMode: 'vtt'` — unchanged path (ffmpeg → WebVTT → native `<track>`). These formats never carried ASS-style positioning to begin with, so there's nothing lost in the conversion; keeping the native `<track>` path for them avoids paying the WASM renderer's cost (init time, a canvas overlay, manual time-sync) where it buys nothing.
  - Bitmap formats (PGS/VOBSUB/DVD) remain unsupported, as before (would need OCR).
- `GET /media/subtitle/:episodeId/:trackIndex` branches on the track's `renderMode` server-side and returns either the cached `.vtt` or the cached raw `.ass` file.
- The mobile player replaces the plain `<track>`-only subtitle handling with a custom picker covering both kinds: `vtt` tracks still use native `<track>` (toggled via `textTrack.mode`), `ass` tracks instantiate a `SubtitlesOctopus` instance pointed at the raw subtitle URL and the video element, torn down (`instance.dispose()`) when the user switches away. Only one subtitle source is ever active at a time.
- `@jellyfin/libass-wasm` ships as a plain classic script (sets `window.SubtitlesOctopus`, no ES module or bare-specifier imports anywhere in it, including its worker) — loaded via a normal `<script src>` tag in `index.html`, served from `node_modules` through one narrowly-scoped static mount (`/vendor/libass-wasm` — not all of `node_modules`, to avoid exposing unrelated packages like `better-sqlite3`'s native build over HTTP). No import map, no bundler, no build step needed anywhere in `src/mobile`.

## Options Considered

### Subtitle rendering

**Option A: libass-wasm client-side rendering (chosen)** — full ASS fidelity, stays toggleable, no forced video transcode, no server-side burn-in cost. Cost: a new ~7.6MB (mostly WASM) dependency, a canvas overlay, and manual lifecycle/sync code in the player.

**Option B: Burn subtitles into the transcoded video** — Rejected. Un-toggleable, and forces every file through a video transcode even when the video codec alone was already fine, which works against the whole point of on-demand conditional transcoding built for ADR-0001.

**Option C: Custom WebVTT `STYLE`/`::cue` rules** — Rejected. Doesn't solve the actual problem: positioning and per-line styling data is discarded by ffmpeg's ASS→WebVTT conversion before any CSS could act on it. This would improve the default CC look uniformly but can't distinguish a positioned sign from spoken dialogue, which was the specific complaint.

### Audio track selection

**Option A: Expose all tracks, remux/transcode on demand for a specific selection (chosen)** — reuses the transcode-job machinery already built, no new subsystem.

**Option B: Always pre-transcode every audio track combination up front** — Rejected. Pure waste of disk and encode time for tracks that may never get picked, worse given the existing 400GB-library disk-pressure concern that already motivated the auto-eviction work.

## Consequences

- New runtime dependency: `@jellyfin/libass-wasm` (pure JS/WASM, no native compilation — doesn't touch the `electron-rebuild` path that `better-sqlite3` needs).
- `episodes.probed_streams` JSON cache gains new fields (`audioTracks`, `subtitles[].renderMode` replacing `vttConvertible`). No DB migration needed — `getOrProbeStreams` treats a cached row missing these fields as stale and re-probes once, self-healing older cache entries transparently.
- Transcode cache filenames are no longer strictly one-per-episode; eviction (`checkAndEvict`) now clears every cached audio-track variant for an episode, not just one, when it goes idle+watched.
- Subtitle and audio track selection are both request-scoped (a query param), not persisted per-episode/series — picking "EN dub" or "Full Subs" is a per-playback choice, not a saved preference. Revisit only if this turns out to be annoying in practice.

## Update 2026-07-11 — JASSUB swapped out for @jellyfin/libass-wasm

The original implementation used **JASSUB**, an actively-maintained WASM port of libass. It surfaced three successive problems, the last of which was fatal enough to drop the library entirely:

1. **Worker import-map inheritance.** JASSUB and its two small runtime deps (`abslink`, `rvfc-polyfill`) ship as ES modules with bare-specifier imports, resolved on the main thread via a `<script type="importmap">`. Its dedicated Worker did not reliably inherit that same import map in this Electron/Chromium build — `new Worker(url, {type:'module'})` failed to resolve the identical specifiers that a main-thread `import()` of the same URL resolved fine. Worked around by pre-bundling the worker's bare-specifier deps at install time via `esbuild` (`scripts/build-jassub-worker.js`).
2. **A hang behind the Local Font Access permission API.** JASSUB's default `queryFonts: 'local'` calls `navigator.permissions.query({name:'local-fonts'})` for any font referenced in the ASS file that isn't the bundled fallback — a permission prompt that never actually surfaced in this context, so the call hung indefinitely and stalled the whole render pipeline behind it. Worked around with `queryFonts: false`.
3. **The canvas never actually painted anything.** After fixing (1) and (2), the subtitle canvas was correctly created, sized, and positioned over the video, and `getEvents()` confirmed the ASS file parsed correctly (hundreds of real, correctly-timed events) — but no text ever appeared on screen, in *either* the desktop test environment or a real Android phone. Isolated with a minimal hand-crafted one-line ASS file (bypassing our server, our extracted file, everything) and an explicit manual `renderer._draw(time, true)` call bypassing JASSUB's own render-scheduling entirely — still nothing painted. This ruled out every layer we controlled (extraction, serving, event data, timing, canvas positioning) and pointed at JASSUB's own WebGL2/OffscreenCanvas draw path.

Rather than keep patching around problems inside a library still stabilizing this exact combination of features (worker bundling, WASM threading, OffscreenCanvas rendering), swapped to **`@jellyfin/libass-wasm`** (the "SubtitlesOctopus" project, maintained by the Jellyfin team and used in production by Jellyfin's own web client — a nearly identical use case: self-hosted media server, browser playback, ASS subtitles). Structurally simpler for this project too: it ships as a **plain classic script** (`window.SubtitlesOctopus`, not an ES module) with a **classic Worker** (`importScripts`, not `type:'module'`) — there are no bare-specifier imports anywhere in it, so problem (1) doesn't exist for this library at all; no import map, no pre-bundle build step, no `esbuild` dependency. `jassub`, `abslink`, `rvfc-polyfill`, `esbuild`, and `scripts/build-jassub-worker.js` were all removed.

## Update 2026-07-11 — Native video controls dropped for a custom control bar (fullscreen fix)

SubtitlesOctopus's canvas is inserted as a **sibling** of `<video>`, not a descendant. The native player controls' fullscreen button puts only the `<video>` element into fullscreen by default, which excludes that sibling canvas from the fullscreen rendering subtree — subtitles stopped rendering the moment the viewer went fullscreen. A first attempt intercepted `fullscreenchange` and redirected `video`'s fullscreen to the wrapping `.player-view` container via `exitFullscreen()` then `requestFullscreen()`. That chained call lost the originating user gesture by the time the second call ran, so on the real device (Android Chrome) the re-enter silently failed and fullscreen just canceled instead of redirecting.

Fixed properly by dropping the native `<video controls>` UI entirely and building a custom control bar (play/pause, seek bar with buffered preview, mute, a settings panel for audio/subtitle track selection, and fullscreen — modeled loosely on Crunchyroll's web player). The fullscreen button now calls `playerView.requestFullscreen()` directly, inside its own click handler — one gesture, one call, no redirect needed — on the `.player-view` wrapper that already contains both the video and the subtitle canvas as descendants. Controls auto-hide after 3s of inactivity during playback and reappear on tap/pointer movement; tapping the bare video toggles play/pause.

## Update 2026-07-11 — Gesture seeking, MKV chapters, skip intro/outro, next episode

Three additions built on top of the custom control bar above:

- **Double-tap-to-seek.** The left/right thirds of `.player-center` are dedicated tap zones (`setupTapZone` in `player.js`). Two taps within 300ms nudge playback ±2s; if the second tap is held past 350ms it keeps nudging every 300ms until released — an indefinite fast-seek at a fixed "2 seconds per tick" ratio, with a fading flash indicator showing the accumulated amount. Implemented on raw `pointerdown`/`pointerup` (not native `dblclick`) for full control over the hold-to-continue behavior.
- **MKV chapters.** `media-probe.js`'s ffprobe call now also passes `-show_chapters`; parsed chapters are cached in `probed_streams` alongside audio/subtitle data (self-healing re-probe already handles the schema change — see `isFreshProbe`). Chapter titles aren't standardized across fansub groups, so `chapterKindFor()` is a best-effort heuristic: titles starting with `op`/`opening`/`intro` are tagged `kind: 'intro'`, `ed`/`ending`/`outro` are tagged `kind: 'outro'`, anything else (`"Part A"`, `"Prologue"`, non-English titles, etc.) gets `kind: null` and simply never grows a skip button rather than guessing wrong. Verified against a real release with a `Prologue`/`Part A`/`Part B`/`OP`/`Preview`/`Глава 05` chapter layout — only `OP` matched, exactly as intended.
- **Skip intro / skip outro.** When `video.currentTime` falls inside the matched chapter's `[start, end)` range, the corresponding button appears (positioned outside `.player-overlay` so it's unaffected by the controls auto-hide) and jumps to the chapter's end on tap.
- **Next episode.** `GET /api/episodes/:id` now also returns `nextEpisode` (`routes.js`'s `findNextEpisode`): the next episode in the same season by `sort_order`, or the first episode of the next non-hidden season if this one was the season's last. The mobile player shows a "Next Episode" button once playback is within 2 minutes of `video.duration`; it's a plain `<a href="#/player/{id}">`, so clicking it reuses the existing hash-router teardown/re-render path rather than any bespoke navigation logic.

## Action Items

1. [x] `media-probe.js`: collect all audio streams, classify subtitles by `renderMode`, add raw ASS extraction, self-healing re-probe
2. [x] `paths.js`: audio-track-aware transcode cache paths, raw `.ass` cache path
3. [x] `transcode.js`: audio-track-parameterized jobs/cache keys, multi-variant eviction, stale-cache sweep regex update
4. [x] `routes.js`: expose `audioTracks`, `?audioTrack=` handling on the media route, `renderMode`-branching subtitle route
5. [x] `remote-server/index.js`: scoped static mount for `@jellyfin/libass-wasm`
6. [x] `index.html`: classic `<script>` tag for `SubtitlesOctopus`
7. [x] `player.js`: audio track picker, `SubtitlesOctopus`-backed subtitle picker alongside native `<track>` for `vtt`-mode tracks
8. [x] `npm install @jellyfin/libass-wasm`
9. [x] End-to-end test against a real dual-audio file and a real positioned-sign ASS file
10. [x] Replace native `<video controls>` with a custom control bar so fullscreen can target the wrapper directly in one user-gesture call
11. [x] `player.js`: double-tap/hold-to-seek gesture zones with flash indicator
12. [x] `media-probe.js`: `-show_chapters` probing + `chapterKindFor` intro/outro heuristic
13. [x] `routes.js`: expose `chapters` + `nextEpisode`; `player.js`: skip-intro/skip-outro/next-episode buttons
