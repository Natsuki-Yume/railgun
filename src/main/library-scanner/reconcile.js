const { detectEpisodeNumber, isSpecialFile, nameSimilarity } = require('./naming');
const seriesQ = require('../db/queries/series');
const seasonsQ = require('../db/queries/seasons');
const episodesQ = require('../db/queries/episodes');

const RENAME_SIMILARITY_THRESHOLD = 0.6;

function findRenameCandidate(missingEpisodes, usedIds, video, detectedNum) {
  return missingEpisodes.find((m) => {
    if (usedIds.has(m.id)) return false;
    if (m.file_size == null || video.size == null || m.file_size !== video.size) return false;
    const sameNumber = m.episode_number_detected != null && m.episode_number_detected === detectedNum;
    const similarName = nameSimilarity(m.display_name, video.fileName) >= RENAME_SIMILARITY_THRESHOLD;
    return sameNumber || similarName;
  });
}

// Applies a scanLibrary() result to the DB. Never deletes rows: a previously-known episode
// path not seen in this scan (file removed, or its whole season/series folder renamed away)
// is flagged is_missing instead. New files are matched against missing episodes in the same
// season by size + (episode number or filename similarity) and treated as a rename when they
// match, preserving progress; series/season display fields are refreshed from disk on every
// rescan since they're folder-derived (custom_name / is_hidden overrides are never touched).
function collectScannedFilePaths(scannedSeriesList) {
  const paths = new Set();
  for (const series of scannedSeriesList) {
    for (const season of series.seasons) {
      for (const video of season.videos) {
        paths.add(video.filePath.toLowerCase());
      }
    }
  }
  return paths;
}

function reconcileLibrary(db, scannedSeriesList) {
  const summary = { seriesAdded: 0, seasonsAdded: 0, episodesAdded: 0, episodesRelinked: 0, episodesMissing: 0 };
  // Computed upfront (pure in-memory, no DB) so rename-detection can treat an episode that's
  // *about to become* missing in this very scan as a candidate too — not just ones already
  // flagged missing from a prior scan. Without this, a same-pass rename (old path gone, new
  // path appears) is never caught: the episode being orphaned isn't marked is_missing until
  // after this whole pass finishes.
  const scannedFilePaths = collectScannedFilePaths(scannedSeriesList);

  const applyScan = db.transaction((list) => {
    for (const seriesDesc of list) {
      let series = seriesQ.getSeriesByFolderPath(db, seriesDesc.folderPath);
      if (!series) {
        series = seriesQ.insertSeries(db, {
          folder_path: seriesDesc.folderPath,
          display_name: seriesDesc.displayName,
          franchise_name: seriesDesc.franchiseName,
          poster_path: seriesDesc.posterPath,
        });
        summary.seriesAdded++;
      } else {
        seriesQ.refreshSeriesFromScan(db, series.id, {
          display_name: seriesDesc.displayName,
          franchise_name: seriesDesc.franchiseName,
          poster_path: seriesDesc.posterPath,
        });
      }

      let firstNewSeasonId = null;

      seriesDesc.seasons.forEach((seasonDesc) => {
        let season = seasonsQ.getSeasonByFolderPath(db, seasonDesc.folderPath);
        if (!season) {
          // Append after whatever's already there (re-reading the max each time so
          // several new seasons discovered in one scan still land in a sane sequential
          // order) rather than using the raw scan-index, which would collide with a
          // manually reordered set of existing seasons.
          const nextSortOrder = seasonsQ.getMaxSortOrderForSeries(db, series.id) + 1;
          season = seasonsQ.insertSeason(db, {
            series_id: series.id,
            folder_path: seasonDesc.folderPath,
            display_name: seasonDesc.displayName,
            sort_order: nextSortOrder,
            is_hidden: seasonDesc.isExtrasHint,
            is_special: seasonDesc.isExtrasHint,
            poster_path: seasonDesc.posterPath,
            synopsis: seasonDesc.synopsis,
          });
          summary.seasonsAdded++;
          if (firstNewSeasonId === null) firstNewSeasonId = season.id;
        } else {
          seasonsQ.refreshSeasonFromScan(db, season.id, {
            display_name: seasonDesc.displayName,
            poster_path: seasonDesc.posterPath,
            synopsis: seasonDesc.synopsis,
          });
        }

        const renameCandidatePool = episodesQ
          .listEpisodesForSeason(db, season.id)
          .filter((e) => e.is_missing === 1 || !scannedFilePaths.has(e.file_path.toLowerCase()));
        const usedMissingIds = new Set();

        seasonDesc.videos.forEach((video, episodeIndex) => {
          const detectedNum = detectEpisodeNumber(video.fileName);
          const existing = episodesQ.getEpisodeByPath(db, video.filePath);

          if (existing) {
            episodesQ.refreshEpisodeFromScan(db, existing.id, {
              file_size: video.size,
              display_name: video.fileName,
              episode_number_detected: detectedNum,
              sort_order: episodeIndex,
            });
            return;
          }

          const renameCandidate = findRenameCandidate(renameCandidatePool, usedMissingIds, video, detectedNum);
          if (renameCandidate) {
            usedMissingIds.add(renameCandidate.id);
            episodesQ.relinkPath(db, renameCandidate.id, {
              file_path: video.filePath,
              file_size: video.size,
              display_name: video.fileName,
              sort_order: episodeIndex,
            });
            summary.episodesRelinked++;
            return;
          }

          episodesQ.insertEpisode(db, {
            season_id: season.id,
            file_path: video.filePath,
            file_size: video.size,
            display_name: video.fileName,
            episode_number_detected: detectedNum,
            sort_order: episodeIndex,
            is_special: isSpecialFile(video.fileName),
          });
          summary.episodesAdded++;
        });
      });

      // First scan of a brand-new series: point it at its first (lowest sort_order) season.
      if (!series.current_season_id && firstNewSeasonId !== null) {
        seriesQ.setCurrentSeason(db, series.id, firstNewSeasonId);
      }
    }
  });

  applyScan(scannedSeriesList);

  const markMissing = db.transaction(() => {
    const knownEpisodes = db.prepare('SELECT id, file_path FROM episodes WHERE is_missing = 0').all();
    for (const ep of knownEpisodes) {
      if (!scannedFilePaths.has(ep.file_path.toLowerCase())) {
        episodesQ.setMissing(db, ep.id, true);
        summary.episodesMissing++;
      }
    }
  });
  markMissing();

  return summary;
}

module.exports = { reconcileLibrary };
