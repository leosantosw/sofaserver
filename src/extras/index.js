'use strict';

const { createTmdbClient } = require('../sources');

const KEEP_MS = 12 * 60 * 60 * 1000;
const MAX_KEPT = 500;
const NOT_FOUND = 404;
const NO_SEASON = { episodes: [], cast: [] };
const NO_CAST = [];

function createExtras({ store, log, tmdb = () => createTmdbClient(store.config()), clock = Date.now }) {
  const kept = new Map();

  function keep(key, value) {
    kept.delete(key);
    kept.set(key, { value, at: clock() });
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
    return value;
  }

  async function remembered(key, none, load) {
    const known = kept.get(key);
    if (known && clock() - known.at < KEEP_MS) return known.value;

    const client = tmdb();
    if (!client) return known?.value ?? none;
    try {
      return keep(key, await load(client));
    } catch (err) {
      if (err.status === NOT_FOUND) return keep(key, none);
      log.warn('extras', `episódios ou elenco não consultados · ${err.message}`);
      return known?.value ?? none;
    }
  }

  const ofSeason = async ({ tmdbId, season }) =>
    tmdbId ? remembered(`season:${tmdbId}:${season}`, NO_SEASON, (client) => client.season(tmdbId, season)) : NO_SEASON;

  const castOfMovie = async (tmdbId) => (tmdbId ? remembered(`movie:${tmdbId}`, NO_CAST, (client) => client.movieCast(tmdbId)) : NO_CAST);

  return { ofSeason, castOfMovie };
}

module.exports = { createExtras };
