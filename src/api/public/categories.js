'use strict';

const { CATEGORIES } = require('./schemas');
const { toWorkCard } = require('./dto');
const { buildHomeRows, KNOWN_IDS } = require('./homeRows');

const LIST_KEY = { movie: 'movies', series: 'series' };

function listCategories(repo, type, { minVotes, cached = null, provider = null, all = false, now = new Date() }) {
  const works = repo.homeWorks(type, { cached, provider, all });
  return buildHomeRows(works, type === 'series' ? repo.workSeasons({ cached, provider }) : [], type, { minVotes, now });
}

function findCategory(repo, type, id, options) {
  if (!KNOWN_IDS.has(id)) return null;
  return listCategories(repo, type, options).find((category) => category.id === id) ?? { id, works: [] };
}

function registerCategories(app, { repo, store }) {
  app.get('/categories', { schema: CATEGORIES }, async (request) => {
    const { preview = 0, type = 'movie', cached = null } = request.query;
    const { tmdb, debrid } = store.config();
    const rows = listCategories(repo, type, { minVotes: tmdb.minVotes, cached, provider: debrid.provider });

    return {
      categories: rows.map(({ id, title, works }) => ({
        id,
        title,
        total: works.length,
        ...(preview ? { [LIST_KEY[type]]: works.slice(0, preview).map((work) => toWorkCard(work, tmdb.minVotes)) } : {}),
      })),
    };
  });
}

module.exports = { registerCategories, findCategory, listCategories };
