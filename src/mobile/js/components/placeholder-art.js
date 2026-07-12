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

function placeholderHtml(name, className) {
  return `<div class="${className}" style="background:${posterGradient(name)}"><span>${escapeHtml(
    initialsFor(name)
  )}</span></div>`;
}

// `hasSource` is a truthy check against the raw filesystem path the API returns (e.g.
// series.displayPosterPath) — it's never used as the actual <img> src, just to decide
// whether one exists at all. The real src is always the ID-based /media/poster/* URL
// (mediaSrc), which never leaks a filesystem path to the browser.
export function posterHtml(name, hasSource, mediaSrc) {
  if (hasSource) {
    return `<img class="poster-img" src="${mediaSrc}" alt="${escapeHtml(name)}" loading="lazy" />`;
  }
  return placeholderHtml(name, 'poster-placeholder');
}

export function episodeThumbnailHtml(name, hasSource, mediaSrc) {
  if (hasSource) {
    return `<img class="ep-thumb-img" src="${mediaSrc}" alt="${escapeHtml(name)}" loading="lazy" />`;
  }
  return placeholderHtml(name, 'ep-thumb-placeholder');
}
