const { scanLibrary } = require('../src/main/library-scanner/scanner');
const { detectEpisodeNumber, naturalSort } = require('../src/main/library-scanner/naming');

const path = require('path');
const root = process.argv[2] || 'D:\\Videos\\Anime';
const appRoot = path.resolve(__dirname, '..');
const result = scanLibrary(root, [appRoot]);

for (const series of result) {
  console.log(`\n=== SERIES: ${series.displayName}${series.franchiseName ? `  [franchise: ${series.franchiseName}]` : ''} ===`);
  console.log(`  folder: ${series.folderPath}`);
  console.log(`  poster: ${series.posterPath || '(none)'}`);
  for (const season of series.seasons) {
    console.log(
      `  -- Season: ${season.displayName}${season.isExtrasHint ? '  [EXTRAS HINT -> auto-hide]' : ''} (${season.videos.length} files)`
    );
    for (const v of season.videos) {
      const num = detectEpisodeNumber(v.fileName);
      console.log(`       ${num === null ? ' ? ' : String(num).padStart(3, ' ')}  ${v.fileName}`);
    }
  }
}

console.log(`\nTotal trackable series: ${result.length}`);
