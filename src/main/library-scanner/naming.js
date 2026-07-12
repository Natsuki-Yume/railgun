const VIDEO_EXTENSIONS = new Set(['.mkv', '.mp4', '.avi', '.webm', '.mov', '.ts', '.m2ts', '.wmv']);

const EXTRAS_FOLDER_RE = /^(nced|ncop|nc|extras?|specials?|ova)\b/i;
const SPECIAL_FILE_RE = /\bSP\s*-|\bOVA\b|\bNC(OP|ED)?\b/i;

// First match wins. Order matters: more specific patterns (SxxExx) must be tried
// before the generic " - N" pattern would otherwise misfire on things like "S03E01".
const EPISODE_NUMBER_PATTERNS = [
  /[Ss]\d{1,2}[Ee](\d{1,3})/, // A Certain Scientific Railgun T - S03E01
  /\bE(\d{1,3})\b/, // Shakugan no Shana T1 - E1
  / - (\d{1,3})[ .\-[]/, // Barakamon - 01 - [...], SnS Final - 01., Railgun - 1.
  /SP\s*-\s*(\d{1,3})/, // SnS S SP - 1
  /\bCap\.?\s*(\d{1,3})\b/i, // "Cap 08" / "Cap. 1" (common in Spanish-fansub naming)
  /(\d{1,3})\s*(?:\[[^\]]*\])?\.\w+$/, // last resort: a bare number right before the extension
  // (optionally followed by one [tag]) — World Trigger 31 [Akira].mp4, ...Cap 08 [Web 1080p].mkv
];

function isVideoFile(fileName) {
  const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}

function isExtrasFolderName(name) {
  return EXTRAS_FOLDER_RE.test(name.trim());
}

function isSpecialFile(fileName) {
  return SPECIAL_FILE_RE.test(fileName);
}

function detectEpisodeNumber(fileName) {
  for (const re of EPISODE_NUMBER_PATTERNS) {
    const m = fileName.match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!Number.isNaN(n)) return n;
    }
  }
  return null;
}

// Splits into alternating runs of digits / non-digits so numeric runs compare
// numerically (handles mixed zero-padding like "- 01" vs "- 1" correctly).
function naturalSortKey(str) {
  return str.match(/\d+|\D+/g) || [str];
}

function naturalCompare(a, b) {
  const ak = naturalSortKey(a);
  const bk = naturalSortKey(b);
  const len = Math.max(ak.length, bk.length);
  for (let i = 0; i < len; i++) {
    const av = ak[i];
    const bv = bk[i];
    if (av === undefined) return -1;
    if (bv === undefined) return 1;
    const aNum = /^\d+$/.test(av);
    const bNum = /^\d+$/.test(bv);
    if (aNum && bNum) {
      const diff = parseInt(av, 10) - parseInt(bv, 10);
      if (diff !== 0) return diff;
    } else {
      const cmp = av.localeCompare(bv, undefined, { sensitivity: 'base' });
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

function naturalSort(strings) {
  return [...strings].sort(naturalCompare);
}

function normalizeForSimilarity(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function bigrams(str) {
  const norm = normalizeForSimilarity(str);
  const grams = [];
  for (let i = 0; i < norm.length - 1; i++) grams.push(norm.slice(i, i + 2));
  return grams;
}

// Dice coefficient over character bigrams — used by the rescan rename-detection heuristic
// to judge whether a new, unmatched file is probably a renamed version of a missing one.
function nameSimilarity(a, b) {
  const ga = bigrams(a);
  const gb = bigrams(b);
  if (ga.length === 0 || gb.length === 0) return ga.length === gb.length ? 1 : 0;
  const pool = [...gb];
  let matches = 0;
  for (const g of ga) {
    const idx = pool.indexOf(g);
    if (idx !== -1) {
      matches++;
      pool.splice(idx, 1);
    }
  }
  return (2 * matches) / (ga.length + gb.length);
}

module.exports = {
  VIDEO_EXTENSIONS,
  isVideoFile,
  isExtrasFolderName,
  isSpecialFile,
  detectEpisodeNumber,
  naturalCompare,
  naturalSort,
  nameSimilarity,
};
