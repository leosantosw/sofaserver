'use strict';

const { HEALTH, STATS } = require('./schemas');
const { registerCatalogs } = require('./catalog');
const { registerCategories } = require('./categories');
const { createListings } = require('./listings');
const { registerSegments } = require('./segments');
const { registerExtras } = require('./extras');
const { registerSearch } = require('./search');
const { authorize } = require('../auth');
const { cacheActive } = require('../../debrid');
const { allowApps } = require('../cors');

/** The read-only API: service routes, the movie and series catalogs and the search. */
async function registerPublicApi(api, { repo, store, cacheStatus, segments, extras }) {
  await allowApps(api);

  // Cache it, but ask every time: the ETag turns an unchanged catalog into a 304.
  api.addHook('onSend', async (request, reply) => {
    if (request.method === 'GET') reply.header('cache-control', 'no-cache');
  });

  api.get('/health', { schema: HEALTH }, async () => ({ status: 'ok', cache: cacheActive(store.config()) }));

  await api.register(async (scoped) => {
    scoped.addHook('onRequest', authorize(() => store.config().apps.token, 'API_TOKEN'));

    scoped.get('/stats', { schema: STATS }, async () => ({
      sources: repo.stats(),
      works: repo.workStats(),
      tmdb: { configured: Boolean(store.config().tmdb.apiKey) },
    }));

    const listings = createListings(repo);
    registerCategories(scoped, { store, listings });
    registerCatalogs(scoped, { repo, store, cacheStatus, listings });
    registerSegments(scoped, { repo, segments });
    registerExtras(scoped, { repo, extras });
    registerSearch(scoped, { repo, store });
  });
}

module.exports = { registerPublicApi };
