'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { openDb } = require('../src/db');
const { createRepo } = require('../src/db/repo');
const { classify } = require('../src/lib/classifier');
const { createExtras } = require('../src/extras');
const { createTmdb } = require('../src/sources/tmdb');
const { buildAuthedServer } = require('./authed');

const HOUR_MS = 3600000;
const SEASON = { tmdbId: 7, season: 1 };
const LEAD = { name: 'Ana', character: 'Lia', photoPath: '/b.jpg' };
const NONE = { episodes: [], cast: [] };
const PILOT = { episode: 1, title: 'Piloto', overview: 'Começo.', stillPath: '/a.jpg', minutes: 24, airDate: '2026-01-10' };

const FOUND = { episodes: [PILOT], cast: [LEAD] };

function setup(answers) {
  const asked = [];
  const warnings = [];
  let at = 0;
  const extras = createExtras({
    log: { warn: (_, message) => warnings.push(message) },
    tmdb: () => ({
      async season(...query) {
        asked.push(query);
        const answer = answers.length > 1 ? answers.shift() : answers[0];
        if (answer instanceof Error) throw answer;
        return answer;
      },
    }),
    clock: () => at,
  });
  return { extras, asked, warnings, advance: (hours) => (at += hours * HOUR_MS) };
}

test('a TMDB season comes out clean, in one request', async () => {
  const urls = [];
  const raw = [
    { episode_number: 1, name: ' Piloto ', overview: 'Começo.', still_path: '/a.jpg', runtime: 24, air_date: '2026-01-10' },
    { episode_number: 2, name: 'Episódio 2', overview: '', still_path: null, runtime: null, air_date: null },
  ];
  const cast = Array.from({ length: 20 }, (_, index) => ({ name: `Pessoa ${index}`, character: '', profile_path: null }));
  cast[0] = { name: 'Ana', character: 'Lia', profile_path: '/b.jpg' };
  const tmdb = createTmdb({ apiKey: 'k', language: 'pt-BR', getJson: async (url) => (urls.push(url.pathname + '?' + url.searchParams.get('append_to_response')), { episodes: raw, credits: { cast } }) });
  const found = await tmdb.season(7, 1);
  assert.deepEqual(found.episodes, [
    PILOT,
    { episode: 2, title: null, overview: null, stillPath: null, minutes: null, airDate: null },
  ]);
  assert.equal(found.cast.length, 12);
  assert.deepEqual(found.cast.slice(0, 2), [LEAD, { name: 'Pessoa 1', character: null, photoPath: null }]);
  assert.deepEqual(urls, ['/3/tv/7/season/1?credits']);
});

test('a season is kept for 12 hours', async () => {
  const { extras, asked, advance } = setup([FOUND]);
  assert.deepEqual(await extras.ofSeason(SEASON), FOUND);
  advance(11);
  await extras.ofSeason(SEASON);
  assert.deepEqual(asked, [[7, 1]]);
  advance(1);
  await extras.ofSeason(SEASON);
  assert.equal(asked.length, 2);
});

test('a failure is not kept and falls back to the old list', async () => {
  const { extras, asked, warnings, advance } = setup([new Error('HTTP 500'), FOUND, new Error('HTTP 500')]);
  assert.deepEqual(await extras.ofSeason(SEASON), NONE);
  assert.deepEqual(await extras.ofSeason(SEASON), FOUND);
  advance(13);
  assert.deepEqual(await extras.ofSeason(SEASON), FOUND);
  assert.equal(asked.length, 3);
  assert.equal(warnings.length, 2);
});

test('a season TMDB does not have is kept as empty', async () => {
  const { extras, asked, warnings } = setup([Object.assign(new Error('HTTP 404'), { status: 404 })]);
  assert.deepEqual(await extras.ofSeason(SEASON), NONE);
  assert.deepEqual(await extras.ofSeason(SEASON), NONE);
  assert.equal(asked.length, 1);
  assert.equal(warnings.length, 0);
});

test('without a TMDB match or key the list is empty', async () => {
  const { extras, asked } = setup([FOUND]);
  assert.deepEqual(await extras.ofSeason({ tmdbId: null, season: 1 }), NONE);
  assert.equal(asked.length, 0);
  const keyless = createExtras({ log: { warn: () => undefined }, tmdb: () => null });
  assert.deepEqual(await keyless.ofSeason(SEASON), NONE);
});

test('GET /api/series/:id/episodes', async () => {
  const repo = createRepo(openDb(':memory:'));
  const name = 'Serie Alfa S01E01 1080p WEB-DL';
  repo.savePage('fake', [{ sourceId: 'a', infohash: null, name, release: classify(name) }]);
  const [work] = (repo.registerWorks(), repo.pendingWorks(1));
  repo.saveWork(work, { status: 'ok', match: { tmdbId: 7, title: 'Serie Alfa', releaseDate: '2020-01-01' } });
  const asked = [];
  const app = await buildAuthedServer(repo, { extras: { ofSeason: async (query) => (asked.push(query), { episodes: [PILOT, { ...PILOT, episode: 2, stillPath: null }], cast: [LEAD] }) } });
  const [{ id }] = (await app.inject('/api/series')).json().series;

  const { stillPath, ...pilot } = PILOT;
  const found = (await app.inject(`/api/series/${id}/episodes?season=1`)).json();
  assert.deepEqual(found, {
    season: 1,
    episodes: [{ ...pilot, still: `https://image.tmdb.org/t/p/w500${stillPath}` }, { ...pilot, episode: 2, still: null }],
    cast: [{ name: 'Ana', character: 'Lia', photo: 'https://image.tmdb.org/t/p/w185/b.jpg' }],
  });
  assert.deepEqual(asked, [SEASON]);
  assert.equal((await app.inject(`/api/series/${id}/episodes`)).statusCode, 400);
  assert.equal((await app.inject('/api/series/999/episodes?season=1')).statusCode, 404);
  assert.equal((await app.inject(`/api/movies/${id}/episodes?season=1`)).statusCode, 404);
  await app.close();
});

test('a movie cast is asked once and a failure leaves it empty', async () => {
  let calls = 0;
  const warnings = [];
  const options = { log: { warn: (_, message) => warnings.push(message) }, clock: () => 0 };
  const extras = createExtras({ ...options, tmdb: () => ({ movieCast: async () => (calls++, [LEAD]) }) });
  assert.deepEqual(await extras.castOfMovie(9), [LEAD]);
  assert.deepEqual(await extras.castOfMovie(9), [LEAD]);
  assert.equal(calls, 1);
  assert.deepEqual(await extras.castOfMovie(null), []);

  const failing = createExtras({ ...options, tmdb: () => ({ movieCast: async () => { throw new Error('HTTP 500'); } }) });
  assert.deepEqual(await failing.castOfMovie(9), []);
  assert.equal(warnings.length, 1);
});

test('GET /api/movies/:id/cast', async () => {
  const repo = createRepo(openDb(':memory:'));
  const name = 'Filme Alfa 2020 1080p WEB-DL';
  repo.savePage('fake', [{ sourceId: 'a', infohash: null, name, release: classify(name) }]);
  const [work] = (repo.registerWorks(), repo.pendingWorks(1));
  repo.saveWork(work, { status: 'ok', match: { tmdbId: 9, title: 'Filme Alfa', releaseDate: '2020-01-01' } });
  const asked = [];
  const app = await buildAuthedServer(repo, { extras: { castOfMovie: async (id) => (asked.push(id), [LEAD]) } });
  const [{ id }] = (await app.inject('/api/movies')).json().movies;

  assert.deepEqual((await app.inject(`/api/movies/${id}/cast`)).json(), {
    cast: [{ name: 'Ana', character: 'Lia', photo: 'https://image.tmdb.org/t/p/w185/b.jpg' }],
  });
  assert.deepEqual(asked, [9]);
  assert.equal((await app.inject('/api/movies/999/cast')).statusCode, 404);
  assert.equal((await app.inject(`/api/series/${id}/cast`)).statusCode, 404);
  await app.close();
});
