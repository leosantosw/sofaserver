'use strict';

const { SEGMENTS } = require('./schemas');

function registerSegments(app, { repo, segments }) {
  app.get('/series/:id/segments', { schema: SEGMENTS }, async (request, reply) => {
    const work = repo.getWork(request.params.id, 'series');
    if (!work) return reply.code(404).send({ error: 'obra nao encontrada' });
    const { season, episode } = request.query;
    return segments.lookup({ tmdbId: work.tmdb_id, season, episode });
  });
}

module.exports = { registerSegments };
