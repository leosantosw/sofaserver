'use strict';

const { CATEGORIES } = require('./schemas');
const { toWorkCard } = require('./dto');

const LIST_KEY = { movie: 'movies', series: 'series' };

function registerCategories(app, { store, listings }) {
  app.get('/categories', { schema: CATEGORIES }, async (request) => {
    const { preview = 0, type = 'movie', cached = null } = request.query;
    const { tmdb, debrid } = store.config();
    const rows = listings.categories(type, { minVotes: tmdb.minVotes, cached, provider: debrid.provider });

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

module.exports = { registerCategories };
