import { api } from '../api.js';
import { escapeHtml, posterHtml, toFileUrl } from '../components/placeholder-art.js';
import { seasonSwitcherHtml, manageSeasonsHtml } from '../components/season-switcher.js';
import { episodeThumbCardHtml, manageEpisodeRowHtml } from '../components/episode-row.js';
import { subscribeProgress, subscribeThumbnailReady } from '../state.js';
import { showToast } from '../components/toast.js';
import { attachScrollToTop } from '../components/scroll-to-top.js';
import { openModal } from '../components/modal.js';

export async function renderSeriesDetail(container, { seriesId, isCurrent = () => true }) {
  container.innerHTML = `<div class="view-loading">Loading…</div>`;

  let detail = await api.getSeriesDetail(seriesId);
  if (!isCurrent()) return undefined;

  let manageMode = false;
  let manageSeasons = null; // all seasons (including hidden), fetched on entering manage mode
  let manageEpisodes = null; // all episodes of the season being managed (including hidden)
  let manageSeasonId = null;

  function currentSeason() {
    return detail.seasons.find((s) => s.id === detail.currentSeasonId);
  }

  function hasAnyProgress(series) {
    return !!(series.progress && series.progress.status !== 'none');
  }

  function render() {
    const { series, seasons, currentSeasonId, episodes } = detail;
    const season = currentSeason();
    container.innerHTML = `
      <div class="series-detail">
        <a href="#/dashboard" class="back-link">&larr; Back to library</a>
        <header class="series-detail-header">
          <div class="series-detail-poster">${posterHtml(series.display_name, (season && season.poster_path) || series.poster_path)}</div>
          <div class="series-detail-meta">
            <h1>${escapeHtml(series.display_name)}</h1>
            ${
              series.franchise_name
                ? `<div class="series-detail-franchise">${escapeHtml(series.franchise_name)}</div>`
                : ''
            }
            <div class="series-detail-episode-count">${episodes.length ? totalEpisodeCountLabel(seasons) : ''}</div>
            <div class="rewatch-control">
              <span>Rewatches: <strong data-rewatch-count>${series.rewatch_count}</strong></span>
              <button class="rewatch-btn" data-rewatch-delta="-1">&minus;</button>
              <button class="rewatch-btn" data-rewatch-delta="1">+</button>
            </div>
            <div class="series-detail-actions">
              <button class="manage-toggle" data-action="toggle-manage">
                ${manageMode ? 'Done managing' : 'Manage seasons & episodes'}
              </button>
              <button class="manage-toggle" data-action="rewatch-from-start">
                ${hasAnyProgress(series) ? 'Rewatch from start' : 'Start watching'}
              </button>
            </div>
            ${season && season.synopsis ? `<p class="series-detail-synopsis">${escapeHtml(season.synopsis)}</p>` : ''}
          </div>
        </header>

        ${
          manageMode
            ? renderManageSection()
            : `${seasons.length > 1 ? seasonSwitcherHtml(seasons, currentSeasonId) : ''}
               <div class="episode-thumb-grid">
                 ${
                   episodes.length === 0
                     ? '<p class="empty-state">No episodes in this season.</p>'
                     : episodes
                         .map((ep) => episodeThumbCardHtml(ep, (season && (season.custom_name || season.display_name)) || series.display_name))
                         .join('')
                 }
               </div>`
        }
      </div>`;
  }

  function totalEpisodeCountLabel(seasons) {
    const total = seasons.reduce((sum, s) => sum + (s.episode_count || 0), 0);
    return seasons.length > 1 ? `${seasons.length} seasons, ${total} episodes` : `${total} episodes`;
  }

  function renderManageSection() {
    if (!manageSeasons) return '<div class="view-loading">Loading…</div>';
    return `
      <section class="manage-section">
        <h2>Seasons</h2>
        <p class="manage-hint">Rename, reorder, or hide seasons that shouldn't show up (extras, wrong groupings, etc).</p>
        ${manageSeasonsHtml(manageSeasons)}
      </section>
      <section class="manage-section">
        <h2>Episodes ${manageSeasonId ? '— ' + escapeHtml(seasonLabel(manageSeasonId)) : ''}</h2>
        <p class="manage-hint">Fix a wrong episode number, or hide a stray file.</p>
        <div class="manage-season-picker">
          ${manageSeasons
            .map(
              (s) =>
                `<button class="season-tab ${s.id === manageSeasonId ? 'active' : ''}" data-manage-pick-season="${s.id}">${escapeHtml(
                  s.custom_name || s.display_name
                )}</button>`
            )
            .join('')}
        </div>
        ${
          manageEpisodes
            ? `<div class="manage-list">${manageEpisodes.map(manageEpisodeRowHtml).join('')}</div>`
            : '<div class="view-loading">Loading…</div>'
        }
      </section>`;
  }

  function seasonLabel(seasonId) {
    const s = manageSeasons && manageSeasons.find((x) => x.id === seasonId);
    return s ? s.custom_name || s.display_name : '';
  }

  async function loadManageData(preferredSeasonId) {
    const fresh = await api.getSeriesDetail(seriesId, { includeHidden: true });
    manageSeasons = fresh.seasons;
    manageSeasonId = preferredSeasonId || detail.currentSeasonId || (manageSeasons[0] && manageSeasons[0].id);
    manageEpisodes = manageSeasonId
      ? await api.getSeasonEpisodes(manageSeasonId, { includeHidden: true })
      : [];
  }

  function openRewatchModal() {
    const season = currentSeason();
    const seasonName = season ? escapeHtml(season.custom_name || season.display_name) : '';
    const hasMultipleSeasons = detail.seasons.length > 1;
    const { close, bodyEl } = openModal({
      title: 'Rewatch from start',
      bodyHtml: `
        <p>Reset watch progress and start over from episode 1.</p>
        ${
          hasMultipleSeasons
            ? `<label class="modal-radio"><input type="radio" name="rewatch-scope" value="series" checked /> Whole series (all seasons)</label>
               <label class="modal-radio"><input type="radio" name="rewatch-scope" value="season" /> Current season only (${seasonName})</label>`
            : `<input type="hidden" name="rewatch-scope" value="series" />`
        }
        <p class="modal-hint">If everything in the chosen scope is currently marked watched, this also counts as +1 rewatch. Otherwise it's treated as a restart, not a rewatch.</p>
        <div class="modal-actions">
          <button type="button" data-modal-cancel>Cancel</button>
          <button type="button" class="modal-confirm-btn" data-modal-confirm>Reset &amp; play episode 1</button>
        </div>
      `,
    });

    bodyEl.querySelector('[data-modal-cancel]').addEventListener('click', close);
    bodyEl.querySelector('[data-modal-confirm]').addEventListener('click', async () => {
      const scopeInput = bodyEl.querySelector('input[name="rewatch-scope"]:checked') || bodyEl.querySelector('input[name="rewatch-scope"]');
      const scope = scopeInput ? scopeInput.value : 'series';
      const seasonId = scope === 'season' ? detail.currentSeasonId : null;
      close();

      const result = await api.rewatchFromStart(seriesId, { scope, seasonId });
      detail = await api.getSeriesDetail(seriesId);
      render();
      showToast(result.rewatchBumped ? 'Rewatch logged — progress reset.' : 'Progress reset.', {
        type: 'success',
      });

      if (result.firstEpisodeId) {
        try {
          await api.playEpisode(result.firstEpisodeId);
        } catch (err) {
          showToast('Could not start playback: ' + err.message);
        }
      }
    });
  }

  render();

  async function onClick(e) {
    const playBtn = e.target.closest('[data-play-episode-id]');
    if (playBtn) {
      const episodeId = Number(playBtn.dataset.playEpisodeId);
      playBtn.disabled = true;
      try {
        await api.playEpisode(episodeId);
      } catch (err) {
        showToast('Could not start playback: ' + err.message);
      } finally {
        playBtn.disabled = false;
      }
      return;
    }

    const seasonTab = e.target.closest('[data-season-id]');
    if (seasonTab) {
      const seasonId = Number(seasonTab.dataset.seasonId);
      await api.setCurrentSeason(seriesId, seasonId);
      const episodes = await api.getSeasonEpisodes(seasonId);
      detail = { ...detail, currentSeasonId: seasonId, episodes };
      render();
      return;
    }

    const rewatchBtn = e.target.closest('[data-rewatch-delta]');
    if (rewatchBtn) {
      const delta = Number(rewatchBtn.dataset.rewatchDelta);
      const updatedSeries = await api.adjustRewatch(seriesId, delta);
      detail = { ...detail, series: updatedSeries };
      render();
      return;
    }

    const rewatchFromStartBtn = e.target.closest('[data-action="rewatch-from-start"]');
    if (rewatchFromStartBtn) {
      if (!hasAnyProgress(detail.series)) {
        // Nothing to reset — just start playing episode 1 of season 1 directly, no modal.
        const firstSeason = detail.seasons[0];
        const firstEpisode = firstSeason ? (await api.getSeasonEpisodes(firstSeason.id))[0] : null;
        if (firstEpisode) {
          try {
            await api.playEpisode(firstEpisode.id);
          } catch (err) {
            showToast('Could not start playback: ' + err.message);
          }
        }
        return;
      }
      openRewatchModal();
      return;
    }

    const toggleManage = e.target.closest('[data-action="toggle-manage"]');
    if (toggleManage) {
      manageMode = !manageMode;
      if (manageMode) {
        render(); // show loading state immediately
        await loadManageData();
      } else {
        // Re-sync the normal view in case anything changed while managing.
        detail = await api.getSeriesDetail(seriesId);
      }
      render();
      return;
    }

    const pickSeason = e.target.closest('[data-manage-pick-season]');
    if (pickSeason) {
      manageSeasonId = Number(pickSeason.dataset.managePickSeason);
      manageEpisodes = null;
      render();
      manageEpisodes = await api.getSeasonEpisodes(manageSeasonId, { includeHidden: true });
      render();
      return;
    }

    const seasonUp = e.target.closest('[data-manage-season-up]');
    const seasonDown = e.target.closest('[data-manage-season-down]');
    if (seasonUp || seasonDown) {
      const id = Number((seasonUp || seasonDown).dataset.manageSeasonUp || (seasonUp || seasonDown).dataset.manageSeasonDown);
      const idx = manageSeasons.findIndex((s) => s.id === id);
      const swapWith = seasonUp ? idx - 1 : idx + 1;
      if (swapWith < 0 || swapWith >= manageSeasons.length) return;
      const reordered = [...manageSeasons];
      [reordered[idx], reordered[swapWith]] = [reordered[swapWith], reordered[idx]];
      manageSeasons = reordered;
      render();
      await api.reorderSeasons(seriesId, manageSeasons.map((s) => s.id));
      detail = await api.getSeriesDetail(seriesId);
      return;
    }

    const seasonHide = e.target.closest('[data-manage-season-hide]');
    if (seasonHide) {
      const id = Number(seasonHide.dataset.manageSeasonHide);
      const wasHidden = seasonHide.dataset.hidden === 'true';
      await api.setSeasonHidden(id, !wasHidden);
      await loadManageData(manageSeasonId);
      detail = await api.getSeriesDetail(seriesId);
      render();
      return;
    }

    const episodeHide = e.target.closest('[data-manage-episode-hide]');
    if (episodeHide) {
      const id = Number(episodeHide.dataset.manageEpisodeHide);
      const wasHidden = episodeHide.dataset.hidden === 'true';
      await api.setEpisodeHidden(id, !wasHidden);
      manageEpisodes = await api.getSeasonEpisodes(manageSeasonId, { includeHidden: true });
      render();
    }
  }
  container.addEventListener('click', onClick);

  async function onChange(e) {
    const seasonNameInput = e.target.closest('[data-manage-season-name]');
    if (seasonNameInput) {
      const id = Number(seasonNameInput.dataset.manageSeasonName);
      await api.renameSeason(id, seasonNameInput.value.trim() || null);
      detail = await api.getSeriesDetail(seriesId);
      return;
    }

    const episodeNumberInput = e.target.closest('[data-manage-episode-number]');
    if (episodeNumberInput) {
      const id = Number(episodeNumberInput.dataset.manageEpisodeNumber);
      const raw = episodeNumberInput.value.trim();
      const num = raw === '' ? null : Number(raw);
      await api.setEpisodeNumber(id, Number.isNaN(num) ? null : num);
    }
  }
  container.addEventListener('change', onChange);

  const unsubscribeProgress = subscribeProgress((payload) => {
    if (payload.seriesId !== seriesId) return;
    const card = container.querySelector(`.episode-thumb-card[data-episode-id="${payload.episodeId}"]`);
    // Progress can change which episode is "current" (season pointer) or introduce a
    // watched/unwatched overlay swap — simplest correct behavior is a full refetch rather
    // than trying to patch every possible visual state by hand. Skipped while managing so
    // an in-progress edit isn't yanked out from under the user.
    if (!manageMode) {
      api.getSeriesDetail(seriesId).then((fresh) => {
        detail = fresh;
        render();
      });
    } else if (card) {
      // Still patch the progress bar in place if visible during manage mode, since we
      // deliberately skip the full refetch there.
      const fill = card.querySelector('.progress-bar-fill');
      if (fill && payload.durationSeconds) {
        const pct = Math.min(100, Math.round((payload.positionSeconds / payload.durationSeconds) * 100));
        fill.style.width = pct + '%';
      }
    }
  });

  const unsubscribeThumbnails = subscribeThumbnailReady(({ episodeId, thumbnailPath }) => {
    container.querySelectorAll(`.episode-thumb-card[data-episode-id="${episodeId}"] .ep-thumb-placeholder`).forEach((el) => {
      const img = document.createElement('img');
      img.className = 'ep-thumb-img';
      img.src = toFileUrl(thumbnailPath);
      el.replaceWith(img);
    });
  });

  const disposeScrollToTop = attachScrollToTop();

  return () => {
    container.removeEventListener('click', onClick);
    container.removeEventListener('change', onChange);
    unsubscribeProgress();
    unsubscribeThumbnails();
    disposeScrollToTop();
  };
}
