const fs = require('fs');
const path = require('path');
const { isVideoFile, isExtrasFolderName, isSpecialFile, detectEpisodeNumber, naturalSort } = require('./naming');

const POSTER_BASENAMES = ['poster', 'cover', 'folder'];
const POSTER_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

// Folders never treated as anime content, regardless of what's under the configured
// library root — matters because this app's own install directory (with node_modules,
// full of .ts-suffixed .d.ts files that would otherwise collide with the .ts video
// extension) can itself live inside the scanned root.
const EXCLUDED_FOLDER_NAMES = new Set(['node_modules', '.git', '.vscode']);

function isExcludedFolder(folderPath, excludeAbsolutePaths) {
  const name = path.basename(folderPath);
  if (name.startsWith('.')) return true;
  if (EXCLUDED_FOLDER_NAMES.has(name)) return true;
  const resolved = path.resolve(folderPath).toLowerCase();
  return excludeAbsolutePaths.some((p) => resolved === path.resolve(p).toLowerCase());
}

function listEntries(dirPath) {
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true });
  } catch (err) {
    return [];
  }
}

// Orders a group of filenames by detected episode number when every file in the group
// has a distinct one — more reliable than filename string order when a season mixes
// files from different release groups with different naming conventions (seen in the
// wild: one batch prefixed "[Group A] ... Cap 08", another plain "... Cap 1", where
// natural-sort-by-filename would group by prefix text instead of by episode number).
// Falls back to natural filename sort when numbers are missing or not unique.
function orderByDetectedNumberThenNaturalSort(names) {
  const items = names.map((name) => ({ name, num: detectEpisodeNumber(name) }));
  const nums = items.map((i) => i.num);
  const allDetected = nums.every((n) => n !== null);
  const allUnique = new Set(nums).size === items.length;
  if (allDetected && allUnique) {
    return [...items].sort((a, b) => a.num - b.num).map((i) => i.name);
  }
  return naturalSort(names);
}

function listVideoFiles(dirPath) {
  const entries = listEntries(dirPath);
  const names = entries.filter((e) => e.isFile() && isVideoFile(e.name)).map((e) => e.name);
  // Specials/OVA/NC files sort to the end of the season by default (still ordered among
  // themselves) — best-effort default; a misplaced file can be hidden via is_hidden.
  const mainNames = names.filter((n) => !isSpecialFile(n));
  const specialNames = names.filter((n) => isSpecialFile(n));
  const ordered = [
    ...orderByDetectedNumberThenNaturalSort(mainNames),
    ...orderByDetectedNumberThenNaturalSort(specialNames),
  ];
  return ordered.map((name) => {
    const fullPath = path.join(dirPath, name);
    let size = null;
    try {
      size = fs.statSync(fullPath).size;
    } catch (err) {
      size = null;
    }
    return { fileName: name, filePath: fullPath, size };
  });
}

function listSubdirs(dirPath, excludeAbsolutePaths = []) {
  const entries = listEntries(dirPath);
  return entries
    .filter((e) => e.isDirectory())
    .map((e) => path.join(dirPath, e.name))
    .filter((p) => !isExcludedFolder(p, excludeAbsolutePaths));
}

function findPoster(dirPath) {
  const entries = listEntries(dirPath).filter((e) => e.isFile());
  for (const base of POSTER_BASENAMES) {
    for (const ext of POSTER_EXTENSIONS) {
      const match = entries.find((e) => e.name.toLowerCase() === `${base}${ext}`);
      if (match) return path.join(dirPath, match.name);
    }
  }
  return null;
}

// Same convention as findPoster: a plain-text file dropped directly in a season folder,
// read once at scan time (not watched live — edit the file and rescan to pick up changes).
function findSynopsis(dirPath) {
  const entries = listEntries(dirPath).filter((e) => e.isFile());
  const match = entries.find((e) => e.name.toLowerCase() === 'synopsis.txt');
  if (!match) return null;
  try {
    const text = fs.readFileSync(path.join(dirPath, match.name), 'utf8').trim();
    return text || null;
  } catch (err) {
    return null;
  }
}

// Recursive folder classification (see plan): a folder with direct video files is a
// SEASON leaf (subfolders under it, e.g. nested NCED&NCOP, are intentionally not visited).
// A folder with no direct videos whose children are all SEASONs is a SERIES.
// A folder with no direct videos and a mix of SERIES/FRANCHISE children (or nested
// franchises) is itself a FRANCHISE — an organizational wrapper, not directly trackable.
function classify(folderPath, excludeAbsolutePaths = []) {
  const videos = listVideoFiles(folderPath);
  if (videos.length > 0) {
    return { type: 'season', folderPath, videos };
  }

  const subdirs = listSubdirs(folderPath, excludeAbsolutePaths);
  const childResults = subdirs.map((d) => classify(d, excludeAbsolutePaths)).filter(Boolean);
  if (childResults.length === 0) return null;

  const allSeasons = childResults.every((c) => c.type === 'season');
  if (allSeasons) {
    return { type: 'series', folderPath, seasons: childResults };
  }
  return { type: 'franchise', folderPath, children: childResults };
}

function baseName(folderPath) {
  return path.basename(folderPath);
}

function toSeasonDescriptor(node) {
  return {
    folderPath: node.folderPath,
    displayName: baseName(node.folderPath),
    videos: node.videos,
    posterPath: findPoster(node.folderPath),
    synopsis: findSynopsis(node.folderPath),
    isExtrasHint: isExtrasFolderName(baseName(node.folderPath)),
  };
}

// Walks a classify() tree and produces a flat list of trackable series descriptors,
// tagging each with the nearest ancestor folder that was classified as a franchise wrapper.
function flattenToSeriesList(node, franchiseName = null) {
  if (!node) return [];

  if (node.type === 'season') {
    // Single-season series: the folder is simultaneously the series and its sole season.
    const season = toSeasonDescriptor(node);
    return [
      {
        folderPath: node.folderPath,
        displayName: baseName(node.folderPath),
        franchiseName,
        posterPath: findPoster(node.folderPath),
        seasons: [season],
      },
    ];
  }

  if (node.type === 'series') {
    return [
      {
        folderPath: node.folderPath,
        displayName: baseName(node.folderPath),
        franchiseName,
        posterPath: findPoster(node.folderPath),
        seasons: node.seasons.map(toSeasonDescriptor),
      },
    ];
  }

  // franchise: not itself trackable, recurse with this folder as the new nearest ancestor.
  const nextFranchiseName = baseName(node.folderPath);
  return node.children.flatMap((child) => flattenToSeriesList(child, nextFranchiseName));
}

function scanLibrary(rootPath, excludeAbsolutePaths = []) {
  const depth1 = listSubdirs(rootPath, excludeAbsolutePaths);
  const seriesList = [];
  for (const folder of depth1) {
    const node = classify(folder, excludeAbsolutePaths);
    if (!node) continue;
    seriesList.push(...flattenToSeriesList(node, null));
  }
  return seriesList;
}

module.exports = {
  classify,
  flattenToSeriesList,
  scanLibrary,
  listVideoFiles,
  listSubdirs,
  findPoster,
  findSynopsis,
};
