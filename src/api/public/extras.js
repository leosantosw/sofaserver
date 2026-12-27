'use strict';

const { EPISODES, MOVIE_CAST } = require('./schemas');
const { episodeOf, actorOf } = require('./dto');

const NOT_FOUND = { error: 'obra nao encontrada' };

function registerExtras(app, { repo, extras }) {
  app.get('/series/:id/episodes', { schema: EPISODES }, async (request, reply) => {
    const work = repo.getWork(request.params.id, 'series');
    if (!work) return reply.code(404).send(NOT_FOUND);
    const { season } = request.query;
    const found = await extras.ofSeason({ tmdbId: work.tmdb_id, season });
    return { season, episodes: found.episodes.map(episodeOf), cast: found.cast.map(actorOf) };
  });

  app.get('/movies/:id/cast', { schema: MOVIE_CAST }, async (request, reply) => {
    const work = repo.getWork(request.params.id, 'movie');
    if (!work) return reply.code(404).send(NOT_FOUND);
    return { cast: (await extras.castOfMovie(work.tmdb_id)).map(actorOf) };
  });
}

module.exports = { registerExtras };
