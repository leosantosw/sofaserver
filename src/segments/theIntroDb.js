'use strict';

const { createHttpClient } = require('../lib/http');

const MEDIA_URL = 'https://api.theintrodb.org/v4/media';

function createTheIntroDb({ getJson } = createHttpClient({ rps: 3, timeoutMs: 6000, retries: 0 })) {
  async function episode({ tvdbId, tmdbId, season, episode: number }) {
    const url = new URL(MEDIA_URL);
    if (tvdbId) url.searchParams.set('tvdb_id', tvdbId);
    else url.searchParams.set('tmdb_id', tmdbId);
    url.searchParams.set('season', season);
    url.searchParams.set('episode', number);
    url.searchParams.set('details', 'true');

    try {
      return await getJson(url);
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  return { episode };
}

module.exports = { createTheIntroDb };
