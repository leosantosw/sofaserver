'use strict';

const { catalogRoutes } = require('./schemas');
const { toWorkCard, toWorkDetail } = require('./dto');
const { findCategory } = require('./categories');
const { normalizeInfohash } = require('../../lib/infohash');

const CATALOGS = [
  {
    path: '/movies',
    type: 'movie',
    key: 'movies',
    schema: catalogRoutes('Movie', 'um filme', 'filmes'),
  },
  {
    path: '/series',
    type: 'series',
    key: 'series',
    schema: catalogRoutes('Series', 'uma série', 'séries'),
  },
];

/**
 * As duas rotas de um tipo. O tipo vem da rota, nunca da query: /movies so
 * responde por filme, inclusive no 404 de um id que existe mas e serie.
 */
function registerCatalog(app, { repo, store, cacheStatus }, { path, type, key, schema }) {
  const notFound = (reply) => reply.code(404).send({ error: 'obra nao encontrada' });
  const minVotes = () => store.config().tmdb.minVotes;
  const provider = () => store.config().debrid.provider;

  app.get(path, { schema: schema.list }, async (request, reply) => {
    const votes = minVotes();
    const { category: id, cached, ...query } = request.query;

    const options = { minVotes: votes, cached: cached ?? null, provider: provider() };

    if (id) {
      const category = findCategory(repo, type, id, { ...options, all: query.all });
      if (!category) return reply.code(404).send({ error: 'categoria nao encontrada' });
      const { page, limit } = query;
      const total = category.works.length;
      return {
        [key]: category.works.slice((page - 1) * limit, page * limit).map((work) => toWorkCard(work, votes)),
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      };
    }

    const { rows, page, limit, total } = repo.listWorks(type, { ...query, ...options });

    return {
      [key]: rows.map((row) => toWorkCard(row, votes)),
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    };
  });

  app.get(`${path}/:id`, { schema: schema.detail }, async (request, reply) => {
    const found = repo.getWork(request.params.id, type);
    if (!found) return notFound(reply);
    const torrents = repo.listTorrents(found.id);
    const hashes = torrents.map((torrent) => normalizeInfohash(torrent.infohash)).filter(Boolean);
    const stored = repo.cachedByHash(provider(), hashes);
    const live = hashes.length ? await cacheStatus.lookup(hashes) : {};
    const cachedByHash = { ...stored, ...Object.fromEntries(Object.entries(live).filter(([, cached]) => cached !== null)) };
    return toWorkDetail(found, minVotes(), torrents, cachedByHash);
  });
}

const registerCatalogs = (app, deps) => CATALOGS.forEach((catalog) => registerCatalog(app, deps, catalog));

module.exports = { registerCatalogs };
