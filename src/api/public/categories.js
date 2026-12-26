'use strict';

const { CATEGORIES } = require('./schemas');
const { toWorkCard } = require('./dto');

// A genre only becomes a row when the catalog has enough of it.
const MIN_PER_GENRE = 10;

// Below this, the new year still shares its row with the previous one.
const MIN_PER_YEAR = 20;

/** Fixed rows, always first, built from columns the catalog already has. */
const FIXED = [
  { id: 'novidades', title: 'Adicionados recentemente', order: 'added' },
  { id: 'melhores', title: 'Melhores notas', order: 'rating' },
];

const KIND_LABEL = { movie: 'Filmes', series: 'Séries' };

const LIST_KEY = { movie: 'movies', series: 'series' };

const slug = (text) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');

const yearRange = (first, last) => ({ from: `${first}-01-01`, before: `${last + 1}-01-01` });

function releasesCategory(repo, type, now) {
  const year = now.getFullYear();
  const enough = repo.countReleased(type, yearRange(year, year)) >= MIN_PER_YEAR;
  const first = enough ? year : year - 1;

  return {
    id: 'lancamentos',
    title: `${KIND_LABEL[type]} de ${enough ? year : `${first} e ${year}`}`,
    released: yearRange(first, year),
    order: 'released',
  };
}

/**
 * Categories are saved queries, not a table: the fixed ones plus one per genre
 * that the catalog actually has. They appear and disappear as the catalog grows.
 */
function listCategories(repo, type, now = new Date()) {
  const genres = repo
    .genreCounts(type)
    .filter((row) => row.total >= MIN_PER_GENRE)
    .map((row) => ({ id: `genero-${slug(row.genre)}`, title: row.genre, genre: row.genre, order: 'default' }));

  return [releasesCategory(repo, type, now), ...FIXED, ...genres];
}

const findCategory = (repo, type, id) => listCategories(repo, type).find((category) => category.id === id) ?? null;

function registerCategories(app, { repo, store }) {
  const minVotes = () => store.config().tmdb.minVotes;

  app.get('/categories', { schema: CATEGORIES }, async (request) => {
    const { preview = 0, type = 'movie', cached = null } = request.query;
    const provider = store.config().debrid.provider;
    const votes = minVotes();

    const categories = listCategories(repo, type).map((category) => {
      const { rows, total } = repo.listWorks(type, {
        limit: Math.max(preview, 1),
        minVotes: votes,
        genre: category.genre ?? null,
        released: category.released ?? null,
        order: category.order,
        cached,
        provider,
      });

      return {
        id: category.id,
        title: category.title,
        total,
        ...(preview ? { [LIST_KEY[type]]: rows.map((row) => toWorkCard(row, votes)) } : {}),
      };
    });

    return { categories: categories.filter((category) => category.total > 0) };
  });
}

module.exports = { registerCategories, findCategory, listCategories };
