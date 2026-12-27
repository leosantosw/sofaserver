'use strict';

const { now } = require('./items');

const GET = `
  SELECT segments, checked_at AS checkedAt FROM episode_segments
  WHERE tmdb_id = @tmdbId AND season = @season AND episode = @episode
`;

const SAVE = `
  INSERT INTO episode_segments (tmdb_id, season, episode, segments, checked_at)
  VALUES (@tmdbId, @season, @episode, @segments, @checkedAt)
  ON CONFLICT (tmdb_id, season, episode) DO UPDATE SET segments = excluded.segments, checked_at = excluded.checked_at
`;

function createEpisodeSegments(db, outsideCatalog) {
  const get = db.prepare(GET);
  const save = db.prepare(SAVE);

  function episodeSegments({ tmdbId, season, episode }) {
    const row = get.get({ tmdbId, season, episode });
    return row ? { segments: JSON.parse(row.segments), checkedAt: row.checkedAt } : null;
  }

  function saveEpisodeSegments({ tmdbId, season, episode }, segments, checkedAt = now()) {
    outsideCatalog(() => save.run({ tmdbId, season, episode, segments: JSON.stringify(segments), checkedAt }));
  }

  return { episodeSegments, saveEpisodeSegments };
}

module.exports = { createEpisodeSegments };
