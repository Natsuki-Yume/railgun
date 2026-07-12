import { api } from '../api.js';
import { escapeHtml } from '../components/placeholder-art.js';
import { openModal } from '../components/modal.js';

const LIBRARY_GUIDE_HTML = `
  <h3>How series/season/episode folders are detected</h3>
  <p>Every folder under your library root is classified automatically, no fixed depth required:</p>
  <ul>
    <li>A folder with video files directly inside it is a <strong>season</strong>.</li>
    <li>A folder whose subfolders are all seasons is a <strong>series</strong> (its own dashboard card).</li>
    <li>A folder whose subfolders are a mix of series (or nested franchises) is a <strong>franchise</strong> — just an organizational wrapper, not tracked itself. Example: <code>To Aru/Railgun/&lt;3 season folders&gt;</code> — "Railgun" is the tracked series, "To Aru" is cosmetic grouping.</li>
    <li>Most single-season anime: just drop episode files directly in the series folder.</li>
  </ul>
  <p>Episode order is figured out from filenames (numbers, <code>SxxExx</code>, etc.) with natural sort as a fallback — it doesn't need to be perfect, since <strong>Manage seasons &amp; episodes</strong> on a series page lets you rename/reorder/hide seasons and fix a wrong episode number by hand.</p>

  <h3>Poster art</h3>
  <p>Drop one of these directly inside a series or season folder:</p>
  <pre>poster.png / poster.jpg
cover.png / cover.jpg
folder.png / folder.jpg</pre>
  <p>Picked up on the next rescan. No image → a generated placeholder is used instead.</p>

  <h3>Synopsis</h3>
  <p>Drop a plain text file named <code>synopsis.txt</code> inside a season folder. Its contents show up on that season's page. Also refreshed on rescan.</p>

  <h3>After adding files</h3>
  <p>Click <strong>Rescan library</strong> above (or just restart the app — it rescans automatically on launch if a library folder is already configured).</p>
`;

const MPV_GUIDE_HTML = `
  <h3>1. Point this app at mpv.exe</h3>
  <p>Set the <strong>mpv.exe path</strong> field above via Browse.</p>

  <h3>2. Install the tracking script</h3>
  <p>Click <strong>Install script</strong> above. It copies a small Lua script into mpv's own <code>scripts</code> folder — it's what reports playback position back to this app while you watch. It never touches any other script you already have installed there.</p>
  <p><strong>Restart mpv</strong> after installing or updating it — mpv only loads scripts on startup.</p>

  <h3>3. Recommended mpv.conf settings</h3>
  <p>Not required by this app's tracking itself, but strongly recommended so mpv resumes exactly where you left off when you reopen a file directly:</p>
  <pre>save-position-on-quit=yes
watch-later-options=start,vid,aid,sid</pre>

  <h3>How it works</h3>
  <p>While you play a file, the script periodically writes the current position to a small local file. This app watches that file and updates the episode's watched/in-progress state — nothing is sent anywhere over the network, it's all local files on this machine.</p>
`;

export async function renderSettings(container, { isCurrent = () => true } = {}) {
  container.innerHTML = `<div class="view-loading">Loading…</div>`;

  let settings = await api.getSettings();
  let scriptStatus = await api.getMpvScriptStatus();
  let thumbStatus = await api.getThumbnailStatus();
  let remoteInfo = await api.getRemoteServerInfo();
  if (!isCurrent()) return undefined;

  let rescanSummary = null;
  let rescanError = null;

  function render() {
    container.innerHTML = `
      <div class="settings-view">
        <a href="#/dashboard" class="back-link">&larr; Back to library</a>
        <h1>Settings</h1>

        <section class="settings-section">
          <div class="settings-section-header">
            <h2>Library</h2>
            <button class="settings-guide-btn" data-action="open-library-guide">Setup guide</button>
          </div>
          <label class="settings-field">
            <span>Library folder</span>
            <div class="settings-field-row">
              <input type="text" data-field="library_root_path" value="${escapeHtml(settings.library_root_path)}" />
              <button data-action="browse-library">Browse…</button>
            </div>
          </label>
          <div class="settings-actions">
            <button data-action="rescan">Rescan library</button>
          </div>
          ${rescanError ? `<p class="settings-error">${escapeHtml(rescanError)}</p>` : ''}
          ${
            rescanSummary
              ? `<p class="settings-summary">
                  Added ${rescanSummary.seriesAdded} series, ${rescanSummary.seasonsAdded} seasons,
                  ${rescanSummary.episodesAdded} episodes. Relinked ${rescanSummary.episodesRelinked}.
                  Missing ${rescanSummary.episodesMissing}.
                </p>`
              : ''
          }
        </section>

        <section class="settings-section">
          <div class="settings-section-header">
            <h2>MPV player</h2>
            <button class="settings-guide-btn" data-action="open-mpv-guide">Setup guide</button>
          </div>
          <label class="settings-field">
            <span>mpv.exe path</span>
            <div class="settings-field-row">
              <input type="text" data-field="mpv_exe_path" value="${escapeHtml(settings.mpv_exe_path)}" />
              <button data-action="browse-mpv">Browse…</button>
            </div>
          </label>

          <div class="settings-field">
            <span>Progress tracking script</span>
            <p class="settings-script-status">${scriptStatusText(scriptStatus)}</p>
            <button data-action="install-script">
              ${scriptStatus.installedExists ? 'Update script' : 'Install script'}
            </button>
            <p class="settings-hint">Restart mpv after installing or updating for the change to take effect.</p>
          </div>
        </section>

        <section class="settings-section">
          <h2>Episode thumbnails (optional)</h2>
          <label class="settings-field">
            <span>ffmpeg.exe path <span class="settings-hint-inline">(leave blank to use PATH)</span></span>
            <div class="settings-field-row">
              <input type="text" data-field="ffmpeg_exe_path" value="${escapeHtml(settings.ffmpeg_exe_path || '')}" placeholder="ffmpeg (from PATH)" />
              <button data-action="browse-ffmpeg">Browse…</button>
            </div>
          </label>
          <p class="settings-script-status">
            ${thumbStatus.ffmpegFound ? `ffmpeg found (${escapeHtml(thumbStatus.ffmpegPath)}). Thumbnails generate automatically in the background — this can take a few minutes for a large library; whatever series/episode you're currently viewing is prioritized.` : 'ffmpeg not found — episode thumbnails are skipped, placeholder art is used instead. Install ffmpeg and set the path above (or add it to PATH) to enable them.'}
          </p>
          <button data-action="recheck-ffmpeg">Recheck</button>
          <p class="settings-hint">If you just installed ffmpeg while this app was already open, click Recheck instead of restarting.</p>
          <button data-action="regenerate-thumbnails">Regenerate all thumbnails</button>
          <p class="settings-hint">Deletes and rebuilds every episode thumbnail from scratch. Use this if thumbnails look wrong or repetitive (e.g. every episode showing the opening sequence).</p>
        </section>

        <section class="settings-section">
          <div class="settings-section-header">
            <h2>Remote access (phone)</h2>
          </div>
          <label class="settings-field settings-checkbox-field">
            <input type="checkbox" data-action="toggle-remote-server" ${remoteInfo.enabled ? 'checked' : ''} />
            <span>Enable — lets your phone browse and play from this library over your home wifi</span>
          </label>
          ${remoteInfo.enabled ? renderRemoteServerDetails(remoteInfo) : ''}
          <p class="settings-hint">
            Only reachable by other devices on the same wifi network — nothing is exposed to the internet.
            For access away from home, use something like Tailscale rather than opening a router port.
          </p>
        </section>
      </div>`;
  }

  function renderRemoteServerDetails(info) {
    const urls = info.lanAddresses.length
      ? info.lanAddresses.map((addr) => `http://${addr}:${info.port}/?token=${info.token}`)
      : [];
    return `
      <div class="remote-server-details">
        <label class="settings-field">
          <span>Port</span>
          <input type="number" data-field="remote_server_port" value="${info.port}" min="1024" max="65535" />
        </label>
        <div class="settings-field">
          <span>Open on your phone's browser</span>
          ${
            urls.length
              ? urls.map((u) => `<div class="remote-url-row"><code>${escapeHtml(u)}</code></div>`).join('')
              : '<p class="settings-hint">No LAN network detected yet — connect this PC to your wifi/ethernet.</p>'
          }
        </div>
        <button data-action="regenerate-remote-token">Regenerate token</button>
        <p class="settings-hint">Regenerating invalidates any phone that already opened the link above — reopen it there with the new URL after.</p>

        <button data-action="clear-transcode-cache">Clear transcode cache</button>
        <p class="settings-hint">
          Episodes your phone can't play natively (HEVC video, or AC3/DTS/FLAC audio) get transcoded once with ffmpeg
          and cached on disk so rewatches are instant. Clear this if you're low on disk space — it just regenerates
          next time you play that episode on your phone.
        </p>
      </div>`;
  }

  function scriptStatusText(status) {
    if (!status.installedExists) return 'Not installed yet.';
    if (status.upToDate) return `Installed and up to date (${escapeHtml(status.installedVersion)}).`;
    return `Installed (${escapeHtml(
      status.installedVersion || 'unknown'
    )}) — update available (${escapeHtml(status.bundledVersion)}).`;
  }

  render();

  async function onClick(e) {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;

    if (action === 'open-library-guide') {
      openModal({ title: 'Library folder setup', bodyHtml: LIBRARY_GUIDE_HTML });
      return;
    }

    if (action === 'open-mpv-guide') {
      openModal({ title: 'MPV setup', bodyHtml: MPV_GUIDE_HTML });
      return;
    }

    if (action === 'browse-library') {
      const picked = await api.browseForLibraryRoot();
      if (picked) {
        settings = await api.setSettings({ library_root_path: picked });
        render();
      }
      return;
    }

    if (action === 'browse-mpv') {
      const picked = await api.browseForMpvExe();
      if (picked) {
        settings = await api.setSettings({ mpv_exe_path: picked });
        render();
      }
      return;
    }

    if (action === 'browse-ffmpeg') {
      const picked = await api.browseForFfmpegExe();
      if (picked) {
        settings = await api.setSettings({ ffmpeg_exe_path: picked });
        thumbStatus = await api.getThumbnailStatus();
        render();
      }
      return;
    }

    if (action === 'rescan') {
      const btn = e.target.closest('[data-action="rescan"]');
      btn.disabled = true;
      const originalText = btn.textContent;
      btn.textContent = 'Scanning…';
      rescanError = null;
      try {
        rescanSummary = await api.rescan();
      } catch (err) {
        rescanError = err.message;
        rescanSummary = null;
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
      render();
      return;
    }

    if (action === 'install-script') {
      scriptStatus = await api.installMpvScript();
      render();
      return;
    }

    if (action === 'recheck-ffmpeg') {
      thumbStatus = await api.recheckThumbnailStatus();
      render();
      return;
    }

    if (action === 'regenerate-thumbnails') {
      const btn = e.target.closest('[data-action="regenerate-thumbnails"]');
      btn.disabled = true;
      const originalText = btn.textContent;
      btn.textContent = 'Regenerating…';
      try {
        thumbStatus = await api.regenerateAllThumbnails();
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
      render();
      return;
    }

    if (action === 'regenerate-remote-token') {
      remoteInfo = await api.regenerateRemoteServerToken();
      render();
      return;
    }

    if (action === 'clear-transcode-cache') {
      const btn = e.target.closest('[data-action="clear-transcode-cache"]');
      btn.disabled = true;
      const originalText = btn.textContent;
      btn.textContent = 'Clearing…';
      try {
        await api.clearTranscodeCache();
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
    }
  }
  container.addEventListener('click', onClick);

  async function onChange(e) {
    if (e.target.dataset.action === 'toggle-remote-server') {
      remoteInfo = await api.setRemoteServerEnabled(e.target.checked);
      render();
      return;
    }

    const field = e.target.dataset.field;
    if (!field) return;

    if (field === 'remote_server_port') {
      const port = Number(e.target.value);
      if (Number.isFinite(port)) remoteInfo = await api.setRemoteServerPort(port);
      render();
      return;
    }

    settings = await api.setSettings({ [field]: e.target.value });
    if (field === 'ffmpeg_exe_path') {
      thumbStatus = await api.getThumbnailStatus();
      render();
    }
  }
  container.addEventListener('change', onChange);

  return () => {
    container.removeEventListener('click', onClick);
    container.removeEventListener('change', onChange);
  };
}
