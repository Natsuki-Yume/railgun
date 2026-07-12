import { escapeHtml } from './placeholder-art.js';

export function seasonSwitcherHtml(seasons, currentSeasonId) {
  return `<div class="season-switcher">${seasons
    .map((s) => {
      const name = s.custom_name || s.display_name;
      const active = s.id === currentSeasonId ? 'active' : '';
      return `<button class="season-tab ${active}" data-season-id="${s.id}">${escapeHtml(name)}</button>`;
    })
    .join('')}</div>`;
}
