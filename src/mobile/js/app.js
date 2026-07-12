import { getToken, setToken } from './api.js';
import { renderDashboard } from './views/dashboard.js';
import { renderSeriesDetail } from './views/series-detail.js';
import { renderPlayer } from './views/player.js';
import { renderTokenGate } from './views/token-gate.js';

const root = document.getElementById('app-root');
let currentDispose = null;
let renderToken = 0;

const routes = [
  { pattern: /^#\/player\/(\d+)$/, render: (r, m, params) => renderPlayer(r, { episodeId: Number(m[1]), ...params }) },
  { pattern: /^#\/series\/(\d+)$/, render: (r, m, params) => renderSeriesDetail(r, { seriesId: Number(m[1]), ...params }) },
  { pattern: /^#\/?$/, render: (r, m, params) => renderDashboard(r, params) },
];

async function route() {
  const myToken = ++renderToken;
  const isCurrent = () => myToken === renderToken;
  const hash = window.location.hash || '#/';

  for (const r of routes) {
    const m = hash.match(r.pattern);
    if (!m) continue;
    let dispose;
    try {
      dispose = await r.render(root, m, { isCurrent });
    } catch (err) {
      if (isCurrent()) root.innerHTML = `<div class="view-error">Failed to load: ${err.message}</div>`;
      return;
    }
    if (!isCurrent()) {
      if (typeof dispose === 'function') dispose();
      return;
    }
    if (currentDispose) currentDispose();
    currentDispose = dispose;
    return;
  }
  window.location.hash = '#/';
}

function consumeUrlToken() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');
  if (!token) return;
  setToken(token);
  // Strip the token from the visible URL/history once it's saved — no reason for it to
  // linger in browser history or be visible if someone looks over your shoulder.
  const url = new URL(window.location.href);
  url.searchParams.delete('token');
  window.history.replaceState(null, '', url.toString());
}

function start() {
  consumeUrlToken();
  if (!getToken()) {
    renderTokenGate(root, start);
    return;
  }
  window.addEventListener('hashchange', route);
  route();
}

start();
