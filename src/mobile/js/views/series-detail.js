import { api, seasonPosterUrl, seriesPosterUrl } from '../api.js';
import { escapeHtml, posterHtml } from '../components/placeholder-art.js';
import { seasonSwitcherHtml } from '../components/season-switcher.js';
import { episodeThumbCardHtml } from '../components/episode-row.js';

export async function renderSeriesDetail(container, { seriesId, isCurrent = () => true }) {
  container.innerHTML = `<div class="view-loading">Loading…</div>`;

  let detail = await api.getSeriesDetail(seriesId);
  if (!isCurrent()) return undefined;

  function currentSeason() {
    return detail.seasons.find((s) => s.id === detail.currentSeasonId);
  }

  function totalEpisodeCountLabel(seasons) {
    const total = seasons.reduce((sum, s) => sum + (s.episode_count || 0), 0);
    return seasons.length > 1 ? `${seasons.length} seasons, ${total} episodes` : `${total} episodes`;
  }

  function render() {
    const { series, seasons, currentSeasonId, episodes } = detail;
    const season = currentSeason();
    const seasonHasPoster = !!(season && season.poster_path);
    container.innerHTML = `
      <div class="series-detail">
        <a href="#/" class="back-link">&larr; Back to library</a>
        <header class="series-detail-header">
          <div class="series-detail-poster">${posterHtml(
            series.display_name,
            seasonHasPoster || series.poster_path,
            season ? seasonPosterUrl(season.id) : seriesPosterUrl(series.id)
          )}</div>
          <div class="series-detail-meta">
            <h1>${escapeHtml(series.display_name)}</h1>
            ${
              series.franchise_name
                ? `<div class="series-detail-franchise">${escapeHtml(series.franchise_name)}</div>`
                : ''
            }
            <div class="series-detail-episode-count">${episodes.length ? totalEpisodeCountLabel(seasons) : ''}</div>
            ${season && season.synopsis ? `<p class="series-detail-synopsis">${escapeHtml(season.synopsis)}</p>` : ''}
          </div>
        </header>

        ${seasons.length > 1 ? seasonSwitcherHtml(seasons, currentSeasonId) : ''}
        <div class="episode-thumb-grid">
          ${
            episodes.length === 0
              ? '<p class="empty-state">No episodes in this season.</p>'
              : episodes
                  .map((ep) => episodeThumbCardHtml(ep, (season && (season.custom_name || season.display_name)) || series.display_name))
                  .join('')
          }
        </div>
      </div>`;
  }

  render();

  async function onClick(e) {
    const seasonTab = e.target.closest('[data-season-id]');
    if (seasonTab) {
      const seasonId = Number(seasonTab.dataset.seasonId);
      await api.setCurrentSeason(seriesId, seasonId);
      const episodes = await api.getSeasonEpisodes(seasonId);
      detail = { ...detail, currentSeasonId: seasonId, episodes };
      render();
    }
  }
  container.addEventListener('click', onClick);

  async function refresh() {
    detail = await api.getSeriesDetail(seriesId);
    if (isCurrent()) render();
  }
  function onVisible() {
    if (document.visibilityState === 'visible') refresh();
  }
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', refresh);

  return () => {
    container.removeEventListener('click', onClick);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', refresh);
  };
}
