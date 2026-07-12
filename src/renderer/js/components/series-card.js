import { posterHtml, episodeThumbnailHtml, escapeHtml } from './placeholder-art.js';
import { episodeDisplayLabel } from './episode-row.js';

function progressPillHtml(progress) {
  if (!progress || progress.totalEpisodes === 0) return '';
  const current = progress.status === 'none' ? 0 : progress.continuousPosition;
  const seasonLine =
    progress.seasonCount > 1 && progress.status !== 'none'
      ? `<div class="progress-pill-season">S${progress.seasonNumber} - ${progress.positionInSeason}</div>`
      : '';
  return `<div class="progress-pill"><div>${current}/${progress.totalEpisodes}</div>${seasonLine}</div>`;
}

export function seriesCardHtml(series) {
  const badge = series.rewatch_count > 0 ? `<span class="badge">Rewatch ×${series.rewatch_count}</span>` : '';
  return `
    <a class="series-card" href="#/series/${series.id}" data-series-id="${series.id}">
      <div class="series-card-poster">
        ${progressPillHtml(series.progress)}
        ${posterHtml(series.display_name, series.displayPosterPath || series.poster_path)}${badge}
      </div>
      <div class="series-card-title">${escapeHtml(series.display_name)}</div>
      ${series.franchise_name ? `<div class="series-card-franchise">${escapeHtml(series.franchise_name)}</div>` : ''}
    </a>`;
}

function formatMinutes(seconds) {
  return Math.max(1, Math.round(seconds / 60)) + 'm';
}

function cwBadgeHtml(row) {
  const ep = row.episode;
  if (row.status === 'caughtUp') return '<span class="cw-badge cw-badge-watched">Watched</span>';
  if (row.status === 'resume' && ep.duration_seconds) {
    return `<span class="cw-badge">${formatMinutes(ep.duration_seconds - ep.position_seconds)} left</span>`;
  }
  if (row.status === 'upNext' && ep.duration_seconds) {
    return `<span class="cw-badge">${formatMinutes(ep.duration_seconds)}</span>`;
  }
  return '';
}

// Crunchyroll-style Continue Watching card: thumbnail-forward, the whole thumbnail is the
// play hitbox (data-play-episode-id lives on the wrap itself, not just the small icon) and
// the whole-thumbnail hover border matches the library series-card's hover behavior.
// Series navigation moved to the title text below, since the thumbnail's primary action is
// now "play" rather than "go to series".
export function continueWatchingCardHtml(row) {
  const ep = row.episode;
  const pct =
    row.status === 'resume' && ep.duration_seconds
      ? Math.min(100, Math.round((ep.position_seconds / ep.duration_seconds) * 100))
      : 0;
  const playIcon = row.status === 'caughtUp' ? '&#8635;' : '&#9654;'; // replay vs play triangle
  return `
    <div class="cw-card" data-episode-id="${ep.id}" data-series-id="${row.seriesId}">
      <div class="cw-card-thumb-wrap" data-play-episode-id="${ep.id}" role="button" title="Play">
        ${episodeThumbnailHtml(row.seriesDisplayName, ep.thumbnail_path)}
        ${cwBadgeHtml(row)}
        <span class="cw-card-play-icon">${playIcon}</span>
        ${
          row.status === 'resume'
            ? `<div class="progress-bar cw-card-progress"><div class="progress-bar-fill" style="width:${pct}%"></div></div>`
            : ''
        }
      </div>
      <div class="cw-card-info">
        <a class="cw-card-title" href="#/series/${row.seriesId}">${escapeHtml(row.seriesDisplayName)}</a>
        <div class="cw-card-episode">${escapeHtml(episodeDisplayLabel(ep, row.seasonDisplayName))}</div>
      </div>
    </div>`;
}
