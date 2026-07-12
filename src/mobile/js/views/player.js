import { api, episodeStreamUrl, mediaUrl, subtitleUrl } from '../api.js';
import { escapeHtml } from '../components/placeholder-art.js';
import { episodeDisplayLabel } from '../components/episode-row.js';

// How often we report position while actively playing — matches the cadence of the
// desktop app's mpv Lua script (track-progress.lua's periodic timer) so both paths behave
// similarly closely to real time.
const REPORT_INTERVAL_MS = 5000;

// Controls auto-hide after this long without a tap/pointer move, same idea as Crunchyroll's
// web player — keeps the video unobstructed during passive watching.
const CONTROLS_HIDE_MS = 3000;

// Double-tap-to-seek gesture (left/right thirds of the video). A double tap nudges by this
// many seconds once; holding the second tap down keeps nudging by the same amount every
// HOLD_TICK_MS until released, i.e. a "2 second ratio" fast-seek.
const SEEK_STEP_SECONDS = 2;
const DOUBLE_TAP_WINDOW_MS = 300;
const HOLD_START_MS = 350;
const HOLD_TICK_MS = 300;

// "Next Episode" button appears once the video is within this many seconds of ending.
const NEXT_EPISODE_THRESHOLD_S = 120;

// @jellyfin/libass-wasm (client-side libass rendering for ASS/SSA subtitles — see
// docs/adr/0002) loads as a plain classic script in index.html, exposing this global.
const SubtitlesOctopus = window.SubtitlesOctopus;
const LIBASS_WORKER_URL = '/vendor/libass-wasm/subtitles-octopus-worker.js';
const LIBASS_LEGACY_WORKER_URL = '/vendor/libass-wasm/subtitles-octopus-worker-legacy.js';

const ICON_PLAY = '<svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
const ICON_VOLUME = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M4 9v6h4l5 5V4L8 9H4zm11.5 3a4.5 4.5 0 0 0-2.5-4.03v8.06A4.5 4.5 0 0 0 15.5 12z"/></svg>';
const ICON_MUTE = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M16.5 12A4.5 4.5 0 0 0 14 8v2.18l2.45 2.45c.03-.2.05-.42.05-.63zM19 12c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.93 8.93 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H4v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/></svg>';
const ICON_SETTINGS = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M19.14 12.94a7.14 7.14 0 0 0 .06-.94 7.14 7.14 0 0 0-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.3 7.3 0 0 0-1.62-.94L14.4 2.68a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.5.5 0 0 0-.6.22L2.67 8.74a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.14.24.42.32.6.22l2.39-.96c.49.38 1.03.7 1.62.94l.36 2.54c.05.24.26.42.5.42h3.84c.24 0 .45-.18.5-.42l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.24.1.5 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/></svg>';
const ICON_FULLSCREEN_ENTER = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>';
const ICON_FULLSCREEN_EXIT = '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>';

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

export async function renderPlayer(container, { episodeId, isCurrent = () => true }) {
  container.innerHTML = `<div class="view-loading">Loading…</div>`;

  let data;
  try {
    data = await api.getEpisode(episodeId);
  } catch (err) {
    if (isCurrent()) container.innerHTML = `<div class="view-error">${escapeHtml(err.message)}</div>`;
    return undefined;
  }
  if (!isCurrent()) return undefined;

  const { episode, season, series, subtitles = [], audioTracks = [], chapters = [], nextEpisode = null } = data;

  if (episode.is_missing) {
    container.innerHTML = `<div class="view-error">This file is missing on disk.</div>`;
    return undefined;
  }

  const backHref = series ? `#/series/${series.id}` : '#/';
  const labelName = (season && (season.custom_name || season.display_name)) || (series && series.display_name) || '';

  // Only 'vtt' tracks get a native <track> element — 'ass' tracks carry positioning/style
  // data WebVTT can't represent, so they're rendered separately via SubtitlesOctopus (see
  // the settings panel below and docs/adr/0002). No `default` attribute on any track —
  // subtitles stay off until the viewer picks one, rather than assuming they want them on.
  const vttSubtitles = subtitles.filter((s) => s.renderMode === 'vtt');
  const assSubtitles = subtitles.filter((s) => s.renderMode === 'ass');

  function trackLabel(s) {
    return s.title || s.language || `Track ${s.index}`;
  }

  const trackTags = vttSubtitles
    .map(
      (s) =>
        `<track kind="subtitles" src="${subtitleUrl(episodeId, s.index)}" srclang="${escapeHtml(
          s.language || 'und'
        )}" label="${escapeHtml(trackLabel(s))}" />`
    )
    .join('');

  const hasSettings = audioTracks.length > 1 || subtitles.length > 0;

  const audioOptionsHtml = audioTracks.length > 1
    ? `<div class="player-settings-section">
        <div class="player-settings-label">Audio</div>
        <div class="player-settings-options" data-group="audio">
          ${audioTracks
            .map(
              (t, i) =>
                `<button type="button" class="player-settings-option${i === 0 ? ' is-active' : ''}" data-value="${t.index}">${escapeHtml(trackLabel(t))}</button>`
            )
            .join('')}
        </div>
      </div>`
    : '';

  const subtitleOptionsHtml = subtitles.length > 0
    ? `<div class="player-settings-section">
        <div class="player-settings-label">Subtitles</div>
        <div class="player-settings-options" data-group="subtitle">
          <button type="button" class="player-settings-option is-active" data-value="off">Off</button>
          ${vttSubtitles.map((s) => `<button type="button" class="player-settings-option" data-value="vtt:${s.index}">${escapeHtml(trackLabel(s))}</button>`).join('')}
          ${assSubtitles.map((s) => `<button type="button" class="player-settings-option" data-value="ass:${s.index}">${escapeHtml(trackLabel(s))}</button>`).join('')}
        </div>
      </div>`
    : '';

  const introChapter = chapters.find((c) => c.kind === 'intro') || null;
  const outroChapter = chapters.find((c) => c.kind === 'outro') || null;

  container.innerHTML = `
    <div class="player-view">
      <video class="player-video" src="${episodeStreamUrl(episodeId)}" autoplay playsinline>${trackTags}</video>
      <div class="player-spinner hidden"><div class="player-spinner-ring"></div></div>
      <div class="player-overlay">
        <div class="player-topbar">
          <a href="${backHref}" class="player-back" aria-label="Back">&larr;</a>
          <div class="player-title">${escapeHtml(episodeDisplayLabel(episode, labelName))}</div>
          ${hasSettings ? `<button type="button" class="player-icon-btn player-settings-btn" aria-label="Settings">${ICON_SETTINGS}</button>` : ''}
        </div>
        <div class="player-center">
          <div class="player-tap-zone player-tap-zone-left" data-dir="-1">
            <div class="player-seek-flash"></div>
          </div>
          <button type="button" class="player-center-btn" aria-label="Play/Pause">${ICON_PAUSE}</button>
          <div class="player-tap-zone player-tap-zone-right" data-dir="1">
            <div class="player-seek-flash"></div>
          </div>
        </div>
        <div class="player-bottombar">
          <div class="player-seek-row">
            <span class="player-time player-time-current">0:00</span>
            <div class="player-seek-wrap">
              <div class="player-seek-track"></div>
              <div class="player-seek-buffered"></div>
              <div class="player-seek-played"></div>
              <input type="range" class="player-seek" min="0" max="100" step="0.1" value="0" aria-label="Seek" />
            </div>
            <span class="player-time player-time-duration">0:00</span>
          </div>
          <div class="player-controls-row">
            <button type="button" class="player-icon-btn player-play-btn" aria-label="Play/Pause">${ICON_PAUSE}</button>
            <button type="button" class="player-icon-btn player-mute-btn" aria-label="Mute">${ICON_VOLUME}</button>
            <div class="player-spacer"></div>
            <button type="button" class="player-icon-btn player-fullscreen-btn" aria-label="Fullscreen">${ICON_FULLSCREEN_ENTER}</button>
          </div>
        </div>
        ${hasSettings ? `<div class="player-settings-panel hidden">${audioOptionsHtml}${subtitleOptionsHtml}</div>` : ''}
      </div>
      <div class="player-context-actions">
        ${introChapter ? `<button type="button" class="player-context-btn player-skip-intro hidden">Skip Intro &#9199;</button>` : ''}
        ${outroChapter ? `<button type="button" class="player-context-btn player-skip-outro hidden">Skip Outro &#9199;</button>` : ''}
        ${nextEpisode ? `<a href="#/player/${nextEpisode.id}" class="player-context-btn player-next-episode hidden">Next Episode &#9654;</a>` : ''}
      </div>
    </div>`;

  const playerView = container.querySelector('.player-view');
  const video = container.querySelector('.player-video');
  const spinner = container.querySelector('.player-spinner');
  const centerBtn = container.querySelector('.player-center-btn');
  const playBtn = container.querySelector('.player-play-btn');
  const muteBtn = container.querySelector('.player-mute-btn');
  const fullscreenBtn = container.querySelector('.player-fullscreen-btn');
  const settingsBtn = container.querySelector('.player-settings-btn');
  const settingsPanel = container.querySelector('.player-settings-panel');
  const seekInput = container.querySelector('.player-seek');
  const seekBuffered = container.querySelector('.player-seek-buffered');
  const seekPlayed = container.querySelector('.player-seek-played');
  const currentTimeEl = container.querySelector('.player-time-current');
  const durationEl = container.querySelector('.player-time-duration');
  const tapZoneLeft = container.querySelector('.player-tap-zone-left');
  const tapZoneRight = container.querySelector('.player-tap-zone-right');
  const skipIntroBtn = container.querySelector('.player-skip-intro');
  const skipOutroBtn = container.querySelector('.player-skip-outro');
  const nextEpisodeBtn = container.querySelector('.player-next-episode');

  let currentAudioTrackIndex = audioTracks[0] ? audioTracks[0].index : null;
  let currentSubtitleSelection = 'off';
  let octopusInstance = null;
  let isSeeking = false;

  // Where to resume after a source reload (audio track switch, or an error-triggered
  // reconnect) — starts at the server-remembered position, then tracks live playback so a
  // reload mid-episode resumes near where it actually was, not back at the original position.
  let resumeAt = episode.position_seconds || 0;
  function trackResumePoint() {
    if (!isSeeking) resumeAt = video.currentTime;
  }
  video.addEventListener('timeupdate', trackResumePoint);

  function onLoadedMetadata() {
    // Resume near where playback left off — skip if we're basically already at the start
    // or right at the end (avoids resuming to a dead-end position).
    if (resumeAt > 1 && resumeAt < video.duration - 2) {
      video.currentTime = resumeAt;
    }
    seekInput.max = String(video.duration || 0);
    durationEl.textContent = formatTime(video.duration);
    // A fresh media resource (video.load()) can reset native TextTrack modes even though
    // the <track> elements themselves stay in the DOM — reapply whatever the viewer had
    // selected rather than silently dropping back to no subtitles.
    applyVttSelection();
  }
  video.addEventListener('loadedmetadata', onLoadedMetadata);

  // Swaps the video source (new audio track, or a reconnect after an error) while keeping
  // playback position. Subtitle selection (native track mode, or the SubtitlesOctopus
  // instance) is untouched here — it's reapplied by onLoadedMetadata / stays valid across a
  // src swap.
  function reloadSource(audioTrackIndex, cacheBust) {
    currentAudioTrackIndex = audioTrackIndex;
    let src = episodeStreamUrl(episodeId, audioTrackIndex);
    if (cacheBust) src += (src.includes('?') ? '&' : '?') + 'retry=1';
    video.src = src;
    video.load();
    video.play().catch(() => {});
  }

  function applyVttSelection() {
    const selectedIndex = currentSubtitleSelection.startsWith('vtt:')
      ? Number(currentSubtitleSelection.slice(4))
      : null;
    vttSubtitles.forEach((s, i) => {
      const tt = video.textTracks[i];
      if (!tt) return;
      tt.mode = selectedIndex === s.index ? 'showing' : 'disabled';
    });
  }

  async function applySubtitleSelection() {
    if (currentSubtitleSelection.startsWith('ass:')) {
      const trackIndex = Number(currentSubtitleSelection.slice(4));
      applyVttSelection(); // selectedIndex resolves to null here — turns off any native track
      const url = subtitleUrl(episodeId, trackIndex);
      if (octopusInstance) {
        octopusInstance.setTrackByUrl(url);
      } else {
        octopusInstance = await new Promise((resolve, reject) => {
          const instance = new SubtitlesOctopus({
            video,
            subUrl: url,
            workerUrl: LIBASS_WORKER_URL,
            legacyWorkerUrl: LIBASS_LEGACY_WORKER_URL,
            onReady: () => resolve(instance),
            onError: () => reject(new Error('SubtitlesOctopus failed to initialize')),
          });
        });
      }
      return;
    }

    if (octopusInstance) {
      octopusInstance.dispose();
      octopusInstance = null;
    }
    applyVttSelection();
  }

  // --- Settings panel (audio + subtitle track pickers) ---------------------------------

  function closeSettingsPanel() {
    if (settingsPanel) settingsPanel.classList.add('hidden');
  }

  if (settingsBtn && settingsPanel) {
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      settingsPanel.classList.toggle('hidden');
      showControls();
    });
    settingsPanel.addEventListener('click', (e) => {
      e.stopPropagation();
      const optionBtn = e.target.closest('.player-settings-option');
      if (!optionBtn) return;
      const group = optionBtn.closest('.player-settings-options');
      const groupName = group.dataset.group;
      group.querySelectorAll('.player-settings-option').forEach((b) => b.classList.remove('is-active'));
      optionBtn.classList.add('is-active');

      if (groupName === 'audio') {
        reloadSource(Number(optionBtn.dataset.value));
      } else if (groupName === 'subtitle') {
        currentSubtitleSelection = optionBtn.dataset.value;
        applySubtitleSelection().catch((err) => console.error('Subtitle switch failed:', err));
      }
      closeSettingsPanel();
    });
    document.addEventListener('click', (e) => {
      if (!settingsPanel.classList.contains('hidden') && !settingsPanel.contains(e.target) && e.target !== settingsBtn) {
        closeSettingsPanel();
      }
    });
  }

  // --- Play / pause ------------------------------------------------------------------------

  function updatePlayIcons() {
    const icon = video.paused ? ICON_PLAY : ICON_PAUSE;
    centerBtn.innerHTML = icon;
    playBtn.innerHTML = icon;
  }
  function togglePlay() {
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }
  centerBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); });
  playBtn.addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); });
  video.addEventListener('play', updatePlayIcons);
  video.addEventListener('pause', updatePlayIcons);

  // --- Mute ----------------------------------------------------------------------------------

  function updateMuteIcon() {
    muteBtn.innerHTML = video.muted || video.volume === 0 ? ICON_MUTE : ICON_VOLUME;
  }
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    video.muted = !video.muted;
    updateMuteIcon();
  });

  // --- Seek bar --------------------------------------------------------------------------------

  seekInput.addEventListener('pointerdown', () => { isSeeking = true; });
  seekInput.addEventListener('input', () => {
    currentTimeEl.textContent = formatTime(Number(seekInput.value));
    if (video.duration) {
      seekPlayed.style.width = `${Math.min(100, (Number(seekInput.value) / video.duration) * 100)}%`;
    }
  });
  seekInput.addEventListener('change', () => {
    video.currentTime = Number(seekInput.value);
    isSeeking = false;
  });

  function updateSeekUi() {
    if (!isSeeking) {
      seekInput.value = String(video.currentTime || 0);
      currentTimeEl.textContent = formatTime(video.currentTime);
    }
    if (video.duration) {
      const buffered = video.buffered;
      const end = buffered.length ? buffered.end(buffered.length - 1) : 0;
      seekBuffered.style.width = `${Math.min(100, (end / video.duration) * 100)}%`;
      seekPlayed.style.width = `${Math.min(100, (Number(seekInput.value) / video.duration) * 100)}%`;
    }
  }
  video.addEventListener('timeupdate', updateSeekUi);
  video.addEventListener('progress', updateSeekUi);

  // --- Buffering spinner -------------------------------------------------------------------

  function showSpinner() { spinner.classList.remove('hidden'); }
  function hideSpinner() { spinner.classList.add('hidden'); }
  video.addEventListener('waiting', showSpinner);
  video.addEventListener('playing', hideSpinner);
  video.addEventListener('canplay', hideSpinner);

  // --- Double-tap-to-seek gesture (left/right thirds) -------------------------------------
  // Two taps within DOUBLE_TAP_WINDOW_MS nudge playback by SEEK_STEP_SECONDS once. If the
  // second tap is held down past HOLD_START_MS, it keeps nudging by the same amount every
  // HOLD_TICK_MS until released — a fast, indefinite seek at a fixed "2 second" ratio.
  function setupTapZone(zoneEl, dir) {
    const flashEl = zoneEl.querySelector('.player-seek-flash');
    let tapArmed = false;
    let tapResetTimer = null;
    let holdStartTimer = null;
    let holdInterval = null;
    let accumulated = 0;
    let flashFadeTimer = null;

    function clampSeek(t) {
      const max = Number.isFinite(video.duration) ? video.duration : Infinity;
      return Math.max(0, Math.min(max, t));
    }

    function flashSeek() {
      clearTimeout(flashFadeTimer);
      const arrow = dir < 0 ? '&laquo;&laquo;' : '&raquo;&raquo;';
      flashEl.innerHTML = dir < 0 ? `${arrow} ${accumulated}s` : `${accumulated}s ${arrow}`;
      flashEl.classList.add('visible');
    }

    function scheduleFlashFade() {
      clearTimeout(flashFadeTimer);
      flashFadeTimer = setTimeout(() => flashEl.classList.remove('visible'), 500);
    }

    function doSeekStep() {
      video.currentTime = clampSeek(video.currentTime + dir * SEEK_STEP_SECONDS);
      accumulated += SEEK_STEP_SECONDS;
      flashSeek();
      showControls();
    }

    function clearHold() {
      clearTimeout(holdStartTimer);
      clearInterval(holdInterval);
      holdStartTimer = null;
      holdInterval = null;
    }

    zoneEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (tapArmed) {
        // Second tap-down of a double tap: fire immediately, then arm the hold-to-continue.
        clearTimeout(tapResetTimer);
        tapArmed = false;
        accumulated = 0;
        doSeekStep();
        holdStartTimer = setTimeout(() => {
          holdInterval = setInterval(doSeekStep, HOLD_TICK_MS);
        }, HOLD_START_MS);
      }
    });

    zoneEl.addEventListener('pointerup', () => {
      clearHold();
      if (!tapArmed && accumulated === 0) {
        // First tap of a potential double tap — arm the window, fall back to just showing
        // controls (a plain single tap) if no second tap follows.
        tapArmed = true;
        tapResetTimer = setTimeout(() => {
          tapArmed = false;
          showControls();
        }, DOUBLE_TAP_WINDOW_MS);
      } else {
        accumulated = 0;
        scheduleFlashFade();
      }
    });

    zoneEl.addEventListener('pointercancel', clearHold);
    zoneEl.addEventListener('pointerleave', clearHold);
  }
  setupTapZone(tapZoneLeft, -1);
  setupTapZone(tapZoneRight, 1);

  // --- Skip intro / skip outro / next episode (from MKV chapter markers, see docs/adr/0002) --
  // These stay visible independent of the auto-hide controls state (see .player-context-
  // actions in player.css) — they're contextual to *where in the episode you are*, not part
  // of the general playback chrome.
  function withinChapter(chapter, t) {
    return !!chapter && t >= chapter.start && t < chapter.end;
  }
  function updateContextButtons() {
    const t = video.currentTime;
    if (skipIntroBtn) skipIntroBtn.classList.toggle('hidden', !withinChapter(introChapter, t));
    if (skipOutroBtn) skipOutroBtn.classList.toggle('hidden', !withinChapter(outroChapter, t));
    if (nextEpisodeBtn && video.duration) {
      nextEpisodeBtn.classList.toggle('hidden', video.duration - t > NEXT_EPISODE_THRESHOLD_S);
    }
  }
  if (skipIntroBtn) {
    skipIntroBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      video.currentTime = introChapter.end;
    });
  }
  if (skipOutroBtn) {
    skipOutroBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      video.currentTime = outroChapter.end;
    });
  }
  if (nextEpisodeBtn) {
    nextEpisodeBtn.addEventListener('click', (e) => e.stopPropagation());
  }
  video.addEventListener('timeupdate', updateContextButtons);

  // --- Fullscreen ------------------------------------------------------------------------------
  // playerView (not the bare <video>) is the fullscreen target, since it contains both the
  // video and the SubtitlesOctopus canvas (inserted as a sibling of <video>, not a
  // descendant) as descendants — keeps subtitles visible in fullscreen. There's no native
  // video fullscreen button anymore (we don't set the `controls` attribute at all), so this
  // button is the only way in — always runs inside a real user gesture.
  function updateFullscreenIcon() {
    fullscreenBtn.innerHTML = document.fullscreenElement ? ICON_FULLSCREEN_EXIT : ICON_FULLSCREEN_ENTER;
  }
  fullscreenBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      playerView.requestFullscreen().catch(() => {});
    }
  });
  document.addEventListener('fullscreenchange', updateFullscreenIcon);

  // --- Auto-hide controls ------------------------------------------------------------------

  let hideTimer = null;
  function showControls() {
    playerView.classList.remove('controls-hidden');
    clearTimeout(hideTimer);
    if (!video.paused) {
      hideTimer = setTimeout(() => {
        if (settingsPanel && !settingsPanel.classList.contains('hidden')) return;
        playerView.classList.add('controls-hidden');
      }, CONTROLS_HIDE_MS);
    }
  }
  playerView.addEventListener('pointerdown', showControls);
  playerView.addEventListener('pointermove', showControls);
  video.addEventListener('play', showControls);
  video.addEventListener('pause', showControls);

  // Tapping the bare video (i.e. not one of the overlay's own controls, which stop
  // propagation) toggles play/pause — the overlay itself has pointer-events: none outside
  // its individual buttons, so this only fires for taps that land on empty video area.
  video.addEventListener('click', togglePlay);

  showControls();
  updatePlayIcons();
  updateMuteIcon();

  // A transcode-in-progress stream is one long-lived HTTP connection for however many
  // minutes the encode takes — real-world phone conditions (wifi hiccup, screen lock,
  // walking out of range) can and do drop it mid-stream. When our server sees the
  // underlying job actually fail it now aborts the connection (res.destroy) instead of
  // ending it cleanly, so this fires a genuine 'error' rather than looking like the video
  // just finished — reconnect once automatically rather than leaving playback stuck.
  let hasRetried = false;
  function onError() {
    if (hasRetried) return; // don't loop forever against a persistently broken transcode
    hasRetried = true;
    reloadSource(currentAudioTrackIndex, true);
  }
  video.addEventListener('error', onError);

  let lastReportedAt = 0;
  function report() {
    if (!video.duration || Number.isNaN(video.duration)) return;
    lastReportedAt = Date.now();
    api.reportProgress(episodeId, video.currentTime, video.duration).catch(() => {});
  }
  function reportThrottled() {
    if (Date.now() - lastReportedAt < REPORT_INTERVAL_MS) return;
    report();
  }

  const interval = setInterval(reportThrottled, REPORT_INTERVAL_MS);
  video.addEventListener('timeupdate', reportThrottled);
  video.addEventListener('pause', report);
  video.addEventListener('ended', report);

  // The interval/timeupdate reporting above needs the tab to be open and running JS —
  // sendBeacon is the one thing that reliably fires as the tab is being backgrounded or
  // closed (fetch from a 'pagehide'/'visibilitychange' handler can get cancelled mid-flight).
  // Auth travels the same way media URLs do here (token query param) since sendBeacon can't
  // set an Authorization header.
  function onVisibilityChange() {
    if (document.visibilityState !== 'hidden' || !video.duration) return;
    const blob = new Blob(
      [JSON.stringify({ position_seconds: video.currentTime, duration_seconds: video.duration })],
      { type: 'application/json' }
    );
    navigator.sendBeacon(mediaUrl(`/api/progress/${episodeId}`), blob);
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    clearInterval(interval);
    clearTimeout(hideTimer);
    video.removeEventListener('timeupdate', trackResumePoint);
    video.removeEventListener('loadedmetadata', onLoadedMetadata);
    video.removeEventListener('error', onError);
    video.removeEventListener('timeupdate', reportThrottled);
    video.removeEventListener('pause', report);
    video.removeEventListener('ended', report);
    video.removeEventListener('timeupdate', updateSeekUi);
    video.removeEventListener('progress', updateSeekUi);
    video.removeEventListener('timeupdate', updateContextButtons);
    video.removeEventListener('waiting', showSpinner);
    video.removeEventListener('playing', hideSpinner);
    video.removeEventListener('canplay', hideSpinner);
    video.removeEventListener('play', updatePlayIcons);
    video.removeEventListener('pause', updatePlayIcons);
    video.removeEventListener('play', showControls);
    video.removeEventListener('pause', showControls);
    video.removeEventListener('click', togglePlay);
    document.removeEventListener('fullscreenchange', updateFullscreenIcon);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (octopusInstance) octopusInstance.dispose();
    report();
    video.pause();
  };
}
