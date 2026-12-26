'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { buildHomeRows } = require('../src/api/public/homeRows');
const { openDb } = require('../src/db');
const { createRepo } = require('../src/db/repo');
const { classify } = require('../src/lib/classifier');
const { buildAuthedServer } = require('./authed');

const NOW = new Date('2026-12-26T12:00:00');
let nextId = 0;

const work = (over = {}) => ({
  id: ++nextId,
  release_date: '2015-06-01',
  genres: null,
  rating: 6,
  votes: 1000,
  last_added: 1,
  ...over,
});

const many = (count, over) => Array.from({ length: count }, () => work(over));
const build = (works, { type = 'movie', seasons = [], minVotes = 10 } = {}) => buildHomeRows(works, seasons, type, { minVotes, now: NOW });
const row = (rows, id) => rows.find((item) => item.id === id);
const ids = (item) => item.works.map(({ id }) => id);

test('what a row shows on opening does not appear in the rows below', () => {
  const works = many(60, { release_date: '2026-03-01', genres: 'Ação, Comédia, Drama', rating: 8 });

  const rows = build(works);
  const opening = rows.flatMap((item) => ids(item).slice(0, 12));

  assert.ok(rows.length >= 4);
  assert.equal(new Set(opening).size, opening.length);
});

test('few votes do not beat a rating confirmed by many people', () => {
  const recent = many(12, { release_date: '2026-01-01', votes: 9000 });
  const added = many(12, { last_added: 9 });
  const hyped = work({ release_date: '2023-01-01', rating: 9.8, votes: 20 });
  const loved = work({ release_date: '2023-01-01', rating: 8.6, votes: 20000 });

  assert.deepEqual(ids(row(build([...recent, ...added, hyped, loved]), 'melhores')), [loved.id, hyped.id]);
});

test('the best row stops at the last 5 years and the old ones go to the classics', () => {
  const added = many(12, { last_added: 9 });
  const recent = work({ release_date: '2021-02-01', rating: 8 });
  const middle = work({ release_date: '2010-02-01', rating: 9 });
  const classic = work({ release_date: '1994-02-01', rating: 9 });

  const rows = build([...added, recent, middle, classic]);

  assert.deepEqual(ids(row(rows, 'melhores')), [recent.id]);
  assert.deepEqual(ids(row(rows, 'classicos')), [classic.id]);
});

test('new seasons only take series from earlier years with a season of this year', () => {
  const returning = work({ release_date: '2019-07-25' });
  const latest = work({ release_date: '2020-07-25' });
  const stopped = work({ release_date: '2018-01-01' });
  const premiere = work({ release_date: '2026-01-01' });
  const seasons = [
    { workId: returning.id, season: 5, year: 2026, arrivedAt: 10 },
    { workId: latest.id, season: 2, year: 2026, arrivedAt: 20 },
    { workId: stopped.id, season: 2, year: 2019, arrivedAt: 30 },
    { workId: premiere.id, season: 2, year: 2026, arrivedAt: 40 },
  ];

  const rows = build([returning, latest, stopped, premiere], { type: 'series', seasons });

  assert.deepEqual(ids(row(rows, 'temporadas')), [latest.id, returning.id]);
});

test('close genres share one row, in portuguese', () => {
  const added = many(24, { last_added: 9 });
  const works = [...added, ...many(6, { genres: 'Sci-Fi & Fantasy' }), ...many(6, { genres: 'Fantasia, Ficção científica' })];

  const genre = row(build(works), 'genero-ficcao');

  assert.equal(genre.title, 'Ficção científica e fantasia');
  assert.equal(genre.works.length, 12);
});

test('paging a row continues where the home stopped, without repeating', async () => {
  const repo = createRepo(openDb(':memory:'));
  const year = new Date().getFullYear();
  for (let i = 0; i < 40; i++) {
    const name = `Filme ${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))} (${year}) 1080p WEB-DL`;
    const release = classify(name);
    repo.savePage('fake', [{ sourceId: `f${i}`, name, release }]);
    repo.registerWorks();
    repo.saveWork({ type: 'movie', title: release.title, year }, { status: 'ok', match: { tmdbId: i + 1, title: name, releaseDate: `${year}-01-01`, rating: 8, votes: 5000 + i } });
  }
  const app = await buildAuthedServer(repo);
  const get = async (url) => (await app.inject(url)).json();

  const home = (await get('/api/categories?preview=12')).categories.find((item) => item.id === 'populares');
  const first = await get('/api/movies?category=populares&limit=12&page=1');
  const others = [await get('/api/movies?category=populares&limit=12&page=2'), await get('/api/movies?category=populares&limit=12&page=3')];
  const unknown = await app.inject('/api/movies?category=genero-inexistente');

  const pages = [first, ...others].flatMap((page) => page.movies.map(({ id }) => id));
  assert.deepEqual(first.movies, home.movies);
  assert.equal(home.total, 28);
  assert.equal(new Set(pages).size, 28);
  assert.equal(unknown.statusCode, 404);
  await app.close();
});
