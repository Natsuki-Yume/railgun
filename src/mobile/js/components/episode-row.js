import { escapeHtml, episodeThumbnailHtml } from './placeholder-art.js';
import { episodeThumbnailUrl } from '../api.js';

export function episodeNumber(episode) {
  if (episode.episode_number_override != null) return episode.episode_number_override;
  if (episode.episode_number_detected != null) return episode.episode_number_detected;
  return episode.sort_order + 1;
}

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

export function episodeThumbCardHtml(episode, labelName) {
  const missingTag = episode.is_missing ? '<span class="tag tag-missing">missing</span>' : '';
  const specialTag = episode.is_special ? '<span class="tag tag-special">special</span>' : '';
  const href = episode.is_missing ? '#' : `#/player/${episode.id}`;
  return `
    <a class="episode-thumb-card state-${episode.watch_state}${episode.is_missing ? ' is-missing' : ''}" data-episode-id="${episode.id}" href="${href}">
      <div class="episode-thumb-wrap" title="${episode.is_missing ? 'File missing' : 'Play'}">
        ${episodeThumbnailHtml(labelName, episode.thumbnail_path, episodeThumbnailUrl(episode.id))}
        <span class="episode-thumb-number-badge">EP ${episodeNumber(episode)}</span>
        ${watchStateOverlay(episode)}
        ${episode.is_missing ? '' : '<span class="episode-thumb-play-icon">&#9654;</span>'}
      </div>
      <div class="episode-thumb-label">${escapeHtml(episodeDisplayLabel(episode, labelName))} ${specialTag}${missingTag}</div>
    </a>`;
}
