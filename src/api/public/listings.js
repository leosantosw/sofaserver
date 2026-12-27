'use strict';

const { buildHomeRows, KNOWN_IDS } = require('./homeRows');
const { similarWorks } = require('./similar');

const dayOf = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

function createListings(repo) {
  let version = null;
  const kept = new Map();

  function remember(key, build) {
    const current = repo.dataVersion();
    if (current !== version) {
      kept.clear();
      version = current;
    }
    if (!kept.has(key)) kept.set(key, build());
    return kept.get(key);
  }

  function works(type, { cached = null, provider = null, all = false }) {
    return remember(JSON.stringify(['works', type, cached, provider, all]), () => repo.homeWorks(type, { cached, provider, all }));
  }

  function categories(type, { minVotes, cached = null, provider = null, all = false, now = new Date() }) {
    return remember(JSON.stringify(['rows', type, cached, provider, all, minVotes, dayOf(now)]), () => {
      const seasons = type === 'series' ? repo.workSeasons({ cached, provider }) : [];
      return buildHomeRows(works(type, { cached, provider, all }), seasons, type, { minVotes, now });
    });
  }

  function category(type, id, options) {
    if (!KNOWN_IDS.has(id)) return null;
    return categories(type, options).find((row) => row.id === id) ?? { id, works: [] };
  }

  const similar = (work, { cached = null, provider = null, limit }) => similarWorks(work, works(work.type, { cached, provider }), limit);

  return { categories, category, similar };
}

module.exports = { createListings };
