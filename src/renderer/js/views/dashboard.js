import { api } from '../api.js';
import { seriesCardHtml, continueWatchingCardHtml } from '../components/series-card.js';
import { subscribeProgress, subscribeThumbnailReady } from '../state.js';
import { showToast } from '../components/toast.js';
import { attachScrollToTop } from '../components/scroll-to-top.js';
import { toFileUrl } from '../components/placeholder-art.js';

function emptyLibraryHtml() {
  return `<div class="empty-state">
    <p>No series found yet.</p>
    <p>Head to <a href="#/settings">Settings</a> to set your library folder and run a scan.</p>
  </div>`;
}

export async function renderDashboard(container, { isCurrent = () => true } = {}) {
  container.innerHTML = `<div class="view-loading">Loading…</div>`;

  let seriesList = await api.getSeriesList();
  let continueWatching = await api.getContinueWatching();
  if (!isCurrent()) return undefined;

  function render() {
    container.innerHTML = `
      <div class="dashboard">
        <header class="dashboard-header">
          <h1>Raïlgun</h1>
          <a href="#/settings" class="settings-link">Settings</a>
        </header>
        ${
          continueWatching.length > 0
            ? `<section class="continue-watching">
                <h2>Continue Watching</h2>
                <div class="cw-row">${continueWatching.map(continueWatchingCardHtml).join('')}</div>
              </section>`
            : ''
        }
        <section class="series-grid-section">
          <h2>Library</h2>
          ${
            seriesList.length === 0
              ? emptyLibraryHtml()
              : `<div class="series-grid">${seriesList.map(seriesCardHtml).join('')}</div>`
          }
        </section>
      </div>`;
  }

  render();

  async function refreshAndRender() {
    [seriesList, continueWatching] = await Promise.all([api.getSeriesList(), api.getContinueWatching()]);
    render();
  }

  async function onClick(e) {
    const playBtn = e.target.closest('[data-play-episode-id]');
    if (!playBtn) return;
    e.preventDefault();
    const episodeId = Number(playBtn.dataset.playEpisodeId);
    playBtn.disabled = true;
    try {
      await api.playEpisode(episodeId);
    } catch (err) {
      showToast('Could not start playback: ' + err.message);
    } finally {
      playBtn.disabled = false;
    }
  }
  container.addEventListener('click', onClick);

  // Progress can shift a card between resume/upNext/caughtUp (not just move a progress
  // bar), so a full data refresh + re-render is simpler and safer than trying to patch
  // the DOM in place for every possible state transition.
  const unsubscribeProgress = subscribeProgress(() => {
    refreshAndRender();
  });

  const unsubscribeThumbnails = subscribeThumbnailReady(({ episodeId, thumbnailPath }) => {
    container.querySelectorAll(`.cw-card[data-episode-id="${episodeId}"] .ep-thumb-placeholder`).forEach((el) => {
      const img = document.createElement('img');
      img.className = 'ep-thumb-img';
      img.src = toFileUrl(thumbnailPath);
      el.replaceWith(img);
    });
  });

  const disposeScrollToTop = attachScrollToTop();

  return () => {
    container.removeEventListener('click', onClick);
    unsubscribeProgress();
    unsubscribeThumbnails();
    disposeScrollToTop();
  };
}
