import { setToken } from '../api.js';

// Fallback for when the page was opened without a ?token= in the URL at all (e.g. the
// bare LAN URL got bookmarked, or the token query string was stripped by whatever shared
// it). Normally the token arrives once via the URL Settings shows on the desktop app and
// is then remembered in localStorage — this shouldn't be the common path.
export function renderTokenGate(container, onSubmit) {
  container.innerHTML = `
    <div class="token-gate">
      <h1>Raïlgun</h1>
      <p>Enter the access token shown in the desktop app's Settings → Remote access panel.</p>
      <form class="token-gate-form">
        <input type="text" name="token" placeholder="Access token" autocomplete="off" autocapitalize="off" />
        <button type="submit">Continue</button>
      </form>
    </div>`;

  container.querySelector('.token-gate-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const value = e.target.elements.token.value.trim();
    if (!value) return;
    setToken(value);
    onSubmit();
  });
}
