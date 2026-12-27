'use strict';

const { createTmdbClient } = require('../sources');
const { now } = require('../db/items');
const { createTheIntroDb } = require('./theIntroDb');
const { pickSegments, EMPTY } = require('./pick');

const DAY_S = 86400;
const COMPLETE_DAYS = 30;
const PARTIAL_DAYS = 1;

const isFresh = ({ segments, checkedAt }, at) =>
  at - checkedAt < (segments.intro && segments.credits ? COMPLETE_DAYS : PARTIAL_DAYS) * DAY_S;

function createSegments({ repo, store, log, introDb = createTheIntroDb(), tmdb = () => createTmdbClient(store.config()), clock = now }) {
  const tvdbIds = new Map();

  async function tvdbIdOf(tmdbId) {
    if (tvdbIds.has(tmdbId)) return tvdbIds.get(tmdbId);
    const client = tmdb();
    if (!client) return null;
    try {
      const tvdbId = await client.tvdbId(tmdbId);
      tvdbIds.set(tmdbId, tvdbId);
      return tvdbId;
    } catch (err) {
      log.warn('segments', `sem o id do TVDB, segue com o da TMDB · ${err.message}`);
      return null;
    }
  }

  async function lookup({ tmdbId, season, episode }) {
    if (!tmdbId) return EMPTY;
    const key = { tmdbId, season, episode };
    const kept = repo.episodeSegments(key);
    if (kept && isFresh(kept, clock())) return kept.segments;

    try {
      const raw = await introDb.episode({ tvdbId: await tvdbIdOf(tmdbId), ...key });
      const segments = raw ? pickSegments(raw) : EMPTY;
      repo.saveEpisodeSegments(key, segments, clock());
      return segments;
    } catch (err) {
      log.warn('segments', `abertura e créditos não consultados · ${err.message}`);
      return kept?.segments ?? EMPTY;
    }
  }

  return { lookup };
}

module.exports = { createSegments };
