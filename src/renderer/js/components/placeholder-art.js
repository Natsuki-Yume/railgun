function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function posterGradient(name) {
  const h = hashString(name);
  const hue1 = h % 360;
  const hue2 = (hue1 + 40 + (h % 60)) % 360;
  return `linear-gradient(135deg, hsl(${hue1} 55% 30%), hsl(${hue2} 55% 16%))`;
}

function initialsFor(name) {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function toFileUrl(absolutePath) {
  const normalized = absolutePath.replace(/\\/g, '/');
  const prefixed = normalized.startsWith('/') ? normalized : '/' + normalized;
  return 'file://' + encodeURI(prefixed);
}

export function posterHtml(name, posterPath) {
  if (posterPath) {
    return `<img class="poster-img" src="${toFileUrl(posterPath)}" alt="${escapeHtml(name)}" loading="lazy" />`;
  }
  return `<div class="poster-placeholder" style="background:${posterGradient(name)}"><span>${escapeHtml(
    initialsFor(name)
  )}</span></div>`;
}

// Same idea as posterHtml but 16:9 (video-frame shaped) instead of 2:3 (poster shaped),
// and keyed off a real generated thumbnail when one exists — used for episodes (Continue
// Watching cards, the episode grid) rather than series/season posters.
export function episodeThumbnailHtml(name, thumbnailPath) {
  if (thumbnailPath) {
    return `<img class="ep-thumb-img" src="${toFileUrl(thumbnailPath)}" alt="${escapeHtml(name)}" loading="lazy" />`;
  }
  return `<div class="ep-thumb-placeholder" style="background:${posterGradient(name)}"><span>${escapeHtml(
    initialsFor(name)
  )}</span></div>`;
}
