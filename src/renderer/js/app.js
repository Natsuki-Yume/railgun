import { renderDashboard } from './views/dashboard.js';
import { renderSeriesDetail } from './views/series-detail.js';
import { renderSettings } from './views/settings.js';
import { initProgressBridge } from './state.js';

const root = document.getElementById('app-root');
let currentDispose = null;
// Bumped on every route() call so a slower, stale in-flight render (e.g. two hash changes
// fired in quick succession) can detect it's no longer current and discard its own result
// instead of clobbering whatever rendered after it.
let renderToken = 0;

const routes = [
  {
    pattern: /^#\/series\/(\d+)$/,
    render: (root_, m, params) => renderSeriesDetail(root_, { seriesId: Number(m[1]), ...params }),
  },
  { pattern: /^#\/settings$/, render: (root_, m, params) => renderSettings(root_, params) },
  { pattern: /^#\/dashboard$/, render: (root_, m, params) => renderDashboard(root_, params) },
];

async function route() {
  const myToken = ++renderToken;
  const isCurrent = () => myToken === renderToken;
  const hash = window.location.hash || '#/dashboard';
  for (const r of routes) {
    const m = hash.match(r.pattern);
    if (m) {
      let dispose;
      try {
        dispose = await r.render(root, m, { isCurrent });
      } catch (err) {
        if (myToken === renderToken) {
          root.innerHTML = `<div class="view-error">Failed to load view: ${err.message}</div>`;
        }
        return;
      }
      if (myToken !== renderToken) {
        // A newer route has since started; this one lost the race, don't apply it.
        if (typeof dispose === 'function') dispose();
        return;
      }
      if (currentDispose) currentDispose();
      currentDispose = dispose;
      return;
    }
  }
  window.location.hash = '#/dashboard';
}

window.addEventListener('hashchange', route);
initProgressBridge();
route();
