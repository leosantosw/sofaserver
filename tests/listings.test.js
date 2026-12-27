'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { openDb } = require('../src/db');
const { createRepo } = require('../src/db/repo');
const { classify } = require('../src/lib/classifier');
const { createListings } = require('../src/api/public/listings');
const { buildAuthedServer } = require('./authed');

const YEAR = new Date().getFullYear();

function addMovie(repo, title, match) {
  const name = `${title} (${YEAR}) 1080p WEB-DL`;
  repo.savePage('fake', [{ sourceId: title, infohash: null, name, release: classify(name) }]);
  repo.registerWorks();
  repo.saveWork(
    { type: 'movie', title, year: YEAR },
    { status: 'ok', match: { title, releaseDate: `${YEAR}-01-01`, rating: 7, votes: 5000, posterPath: '/p.jpg', ...match } }
  );
}

function counting(repo) {
  const calls = { homeWorks: 0 };
  return {
    calls,
    repo: { ...repo, homeWorks: (...args) => (calls.homeWorks++, repo.homeWorks(...args)) },
  };
}

test('the home rows are built once while the catalog does not change', () => {
  const real = createRepo(openDb(':memory:'));
  addMovie(real, 'Alfa', { tmdbId: 1 });
  const { repo, calls } = counting(real);
  const listings = createListings(repo);

  listings.categories('movie', { minVotes: 10 });
  listings.categories('movie', { minVotes: 10 });
  assert.equal(calls.homeWorks, 1);

  addMovie(real, 'Beta', { tmdbId: 2 });
  const [first] = listings.categories('movie', { minVotes: 10 });
  assert.equal(calls.homeWorks, 2);
  assert.deepEqual(first.works.map((work) => work.title).sort(), ['Alfa', 'Beta']);
});

test('the kept rows follow the cache filter, the minimum of votes and the date', () => {
  const real = createRepo(openDb(':memory:'));
  for (let i = 0; i < 14; i++) addMovie(real, `Filme ${String.fromCharCode(65 + i)}`, { tmdbId: i + 1 });
  const listings = createListings(real);

  const now = listings.categories('movie', { minVotes: 10 });
  const nextYear = listings.categories('movie', { minVotes: 10, now: new Date(YEAR + 5, 0, 1) });
  const strict = listings.categories('movie', { minVotes: 9000 });
  const cached = listings.categories('movie', { minVotes: 10, cached: true, provider: 'torbox' });

  assert.ok(now.some((row) => row.id === 'lancamentos'));
  assert.ok(!nextYear.some((row) => row.id === 'lancamentos'));
  assert.ok(now.some((row) => row.id === 'populares') && !strict.some((row) => row.id === 'populares'));
  assert.deepEqual(cached, []);
});

test('similar titles share genres, best match first, and never include the title itself', async () => {
  const repo = createRepo(openDb(':memory:'));
  addMovie(repo, 'Alfa', { tmdbId: 1, genres: ['Terror', 'Suspense'] });
  addMovie(repo, 'Beta', { tmdbId: 2, genres: ['Terror'] });
  addMovie(repo, 'Gama', { tmdbId: 3, genres: ['Terror', 'Suspense'] });
  addMovie(repo, 'Delta', { tmdbId: 4, genres: ['Romance'] });
  addMovie(repo, 'Epsilon', { tmdbId: 5, genres: null });
  const app = await buildAuthedServer(repo);
  const idOf = (title) => repo.homeWorks('movie').find((work) => work.title === title).id;
  const similar = async (title, query = '') => (await app.inject(`/api/movies/${idOf(title)}/similar${query}`)).json().movies.map((movie) => movie.title);

  assert.deepEqual(await similar('Alfa'), ['Gama', 'Beta']);
  assert.deepEqual(await similar('Alfa', '?limit=1'), ['Gama']);
  assert.deepEqual(await similar('Epsilon'), []);
  assert.equal((await app.inject('/api/movies/999/similar')).statusCode, 404);
  assert.equal((await app.inject(`/api/series/${idOf('Alfa')}/similar`)).statusCode, 404);
  await app.close();
});

test('an unchanged cache answer is not written again right away', () => {
  const repo = createRepo(openDb(':memory:'));
  const hash = 'a'.repeat(40);
  repo.saveCacheAnswers('torbox', { [hash]: true });
  const before = repo.dataVersion();

  repo.saveCacheAnswers('torbox', { [hash]: true });
  assert.equal(repo.dataVersion(), before);

  repo.saveCacheAnswers('torbox', { [hash]: false });
  assert.notEqual(repo.dataVersion(), before);
  assert.deepEqual(repo.cachedByHash('torbox', [hash]), { [hash]: false });
});
