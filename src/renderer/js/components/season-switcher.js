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

export function manageSeasonsHtml(seasons) {
  return `<div class="manage-list">
    ${seasons
      .map(
        (s, i) => `
      <div class="manage-row" data-manage-season-id="${s.id}">
        <div class="manage-reorder">
          <button data-manage-season-up="${s.id}" ${i === 0 ? 'disabled' : ''} title="Move up">&uarr;</button>
          <button data-manage-season-down="${s.id}" ${
            i === seasons.length - 1 ? 'disabled' : ''
          } title="Move down">&darr;</button>
        </div>
        <input
          type="text"
          class="manage-name-input"
          data-manage-season-name="${s.id}"
          value="${escapeHtml(s.custom_name || '')}"
          placeholder="${escapeHtml(s.display_name)}"
        />
        <button class="manage-hide-btn" data-manage-season-hide="${s.id}" data-hidden="${s.is_hidden ? 'true' : 'false'}">
          ${s.is_hidden ? 'Unhide' : 'Hide'}
        </button>
      </div>`
      )
      .join('')}
  </div>`;
}
