import { escapeHtml, episodeThumbnailHtml } from './placeholder-art.js';

export function episodeNumber(episode) {
  if (episode.episode_number_override != null) return episode.episode_number_override;
  if (episode.episode_number_detected != null) return episode.episode_number_detected;
  return episode.sort_order + 1;
}

// Default display label used everywhere except Manage mode (which needs the raw filename
// to identify the actual file) — raw release-group filenames are noisy and inconsistent,
// so this is the one thing we can reliably produce ourselves without any metadata source.
// `labelName` should be the current SEASON's name (custom_name || display_name), not the
// series name — for a multi-season series that's the meaningful distinction (e.g. "EP 1 -
// Shakugan no Shana Second", not "EP 1 - Shana Series" for every season alike).
export function episodeDisplayLabel(episode, labelName) {
  return `EP ${episodeNumber(episode)} - ${labelName}`;
}

function watchStateOverlay(episode) {
  if (episode.watch_state === 'watched') {
    return '<div class="ep-thumb-watched-overlay"><span class="ep-thumb-check">&#10003;</span></div>';
  }
  if (episode.watch_state === 'started' && episode.duration_seconds) {
    const pct = Math.min(100, Math.round((episode.position_seconds / episode.duration_seconds) * 100));
    return `<div class="progress-bar ep-thumb-progress"><div class="progress-bar-fill" style="width:${pct}%"></div></div>`;
  }
  return '';
}

// Thumbnail-grid card used by the Series Detail episode grid. The whole thumbnail is the
// play hitbox (data-play-episode-id on the wrap, not just the small icon), and hovers as
// one unit — consistent with the Continue Watching cards and the library series-card.
export function episodeThumbCardHtml(episode, labelName) {
  const missingTag = episode.is_missing ? '<span class="tag tag-missing">missing</span>' : '';
  const specialTag = episode.is_special ? '<span class="tag tag-special">special</span>' : '';
  const playAttr = episode.is_missing ? '' : `data-play-episode-id="${episode.id}"`;
  return `
    <div class="episode-thumb-card state-${episode.watch_state}${episode.is_missing ? ' is-missing' : ''}" data-episode-id="${episode.id}">
      <div class="episode-thumb-wrap" ${playAttr} role="button" title="${episode.is_missing ? 'File missing' : 'Play'}">
        ${episodeThumbnailHtml(labelName, episode.thumbnail_path)}
        <span class="episode-thumb-number-badge">EP ${episodeNumber(episode)}</span>
        ${watchStateOverlay(episode)}
        ${episode.is_missing ? '' : '<span class="episode-thumb-play-icon">&#9654;</span>'}
      </div>
      <div class="episode-thumb-label">${escapeHtml(episodeDisplayLabel(episode, labelName))} ${specialTag}${missingTag}</div>
    </div>`;
}

export function manageEpisodeRowHtml(episode) {
  return `
    <div class="manage-row" data-manage-episode-id="${episode.id}">
      <span class="manage-episode-name">${escapeHtml(episode.display_name)}</span>
      <input
        type="number"
        class="manage-number-input"
        data-manage-episode-number="${episode.id}"
        value="${episode.episode_number_override ?? ''}"
        placeholder="${episode.episode_number_detected ?? episode.sort_order + 1}"
      />
      <button class="manage-hide-btn" data-manage-episode-hide="${episode.id}" data-hidden="${episode.is_hidden ? 'true' : 'false'}">
        ${episode.is_hidden ? 'Unhide' : 'Hide'}
      </button>
    </div>`;
}
