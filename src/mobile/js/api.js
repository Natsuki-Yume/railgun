const TOKEN_KEY = 'lat_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

async function apiFetch(path, opts = {}) {
  const headers = { Authorization: 'Bearer ' + getToken(), ...(opts.headers || {}) };
  if (opts.body) headers['Content-Type'] = 'application/json';

  const res = await fetch(path, { ...opts, headers });
  if (!res.ok) {
    if (res.status === 401) clearToken();
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// Video/image src attributes can't set an Authorization header, so the token travels as a
// query param for these instead — same token, same server-side check (see remote-server/auth.js).
export function mediaUrl(path) {
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}token=${encodeURIComponent(getToken() || '')}`;
}

export const api = {
  getSeriesList: () => apiFetch('/api/series'),
  getContinueWatching: () => apiFetch('/api/continue-watching'),
  getSeriesDetail: (seriesId) => apiFetch(`/api/series/${seriesId}`),
  getEpisode: (episodeId) => apiFetch(`/api/episodes/${episodeId}`),
  getSeasonEpisodes: (seasonId) => apiFetch(`/api/seasons/${seasonId}/episodes`),
  setCurrentSeason: (seriesId, seasonId) =>
    apiFetch(`/api/series/${seriesId}/current-season`, { method: 'POST', body: JSON.stringify({ seasonId }) }),
  reportProgress: (episodeId, positionSeconds, durationSeconds) =>
    apiFetch(`/api/progress/${episodeId}`, {
      method: 'POST',
      body: JSON.stringify({ position_seconds: positionSeconds, duration_seconds: durationSeconds }),
    }),
};

export function episodeStreamUrl(episodeId, audioTrackIndex) {
  const path = `/media/episode/${episodeId}`;
  return mediaUrl(audioTrackIndex != null ? `${path}?audioTrack=${audioTrackIndex}` : path);
}

export function episodeThumbnailUrl(episodeId) {
  return mediaUrl(`/media/thumbnail/${episodeId}`);
}

export function subtitleUrl(episodeId, trackIndex) {
  return mediaUrl(`/media/subtitle/${episodeId}/${trackIndex}`);
}

export function seriesPosterUrl(seriesId) {
  return mediaUrl(`/media/poster/series/${seriesId}`);
}

export function seasonPosterUrl(seasonId) {
  return mediaUrl(`/media/poster/season/${seasonId}`);
}
