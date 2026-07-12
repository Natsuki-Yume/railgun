import { api } from '../api.js';
import { seriesCardHtml, continueWatchingCardHtml } from '../components/series-card.js';

function emptyLibraryHtml() {
  return `<div class="empty-state"><p>No series found yet on the desktop app's library.</p></div>`;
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

  async function refresh() {
    [seriesList, continueWatching] = await Promise.all([api.getSeriesList(), api.getContinueWatching()]);
    if (isCurrent()) render();
  }

  // No push channel from the desktop app to the phone (unlike the desktop renderer's IPC
  // progress:updated event) — refetch when the tab regains focus/visibility instead, which
  // covers "watched on desktop, then picked the phone back up" and "resumed the phone tab".
  function onVisible() {
    if (document.visibilityState === 'visible') refresh();
  }
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', refresh);

  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', refresh);
  };
}
