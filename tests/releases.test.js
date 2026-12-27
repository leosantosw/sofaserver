'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { openDb } = require('../src/db');
const { createRepo } = require('../src/db/repo');
const { createListings } = require('../src/api/public/listings');
const { classify } = require('../src/lib/classifier');
const { buildAuthedServer } = require('./authed');

function addWork(repo, { title, type = 'movie', releaseDate }) {
  const year = Number(releaseDate.slice(0, 4));
  const name = type === 'movie' ? `${title} (${year}) 1080p WEB-DL` : `${title} S01E01 1080p WEB-DL`;
  const release = classify(name);
  repo.savePage('fake', [{ sourceId: `${type}-${title}`, name, release }]);
  repo.registerWorks();
  const work = { type, title: release.title, year: type === 'movie' ? year : null };
  repo.saveWork(work, { status: 'ok', match: { tmdbId: Math.abs([...title].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7)) % 1e9, title, releaseDate } });
}

const newRepo = () => createRepo(openDb(':memory:'));
const letters = (n) => String.fromCharCode(65 + Math.floor(n / 26), 65 + (n % 26));
const releasesOf = (repo, type, date) => createListings(repo).categories(type, { minVotes: 10, now: new Date(date) }).find((row) => row.id === 'lancamentos');

function fillYear(repo, year, count) {
  for (let i = 0; i < count; i++) addWork(repo, { title: `Filme ${letters(i)} De${year}`, releaseDate: `${year}-01-${String(i + 1).padStart(2, '0')}` });
}

test('the first row is the current year, with the kind in the title', () => {
  const repo = newRepo();
  fillYear(repo, 2026, 20);

  const [first] = createListings(repo).categories('movie', { minVotes: 10, now: new Date('2026-12-26T12:00:00') });

  assert.deepEqual([first.id, first.title], ['lancamentos', 'Filmes de 2026']);
});

test('right after the year turns, the row covers both years until the new one has enough', () => {
  const repo = newRepo();
  fillYear(repo, 2026, 20);
  fillYear(repo, 2027, 19);

  assert.equal(releasesOf(repo, 'movie', '2027-01-20T12:00:00').title, 'Filmes de 2026 e 2027');

  addWork(repo, { title: 'O Vigesimo', releaseDate: '2027-01-21' });
  assert.equal(releasesOf(repo, 'movie', '2027-01-22T12:00:00').title, 'Filmes de 2027');
  addWork(repo, { title: 'Uma Serie', type: 'series', releaseDate: '2026-05-01' });
  assert.equal(releasesOf(repo, 'series', '2027-01-22T12:00:00').title, 'Séries de 2026 e 2027');
});

test('the order is the release date, not the arrival, and other years stay out', async () => {
  const repo = newRepo();
  const year = new Date().getFullYear();
  addWork(repo, { title: 'Dezembro', releaseDate: `${year}-12-10` });
  addWork(repo, { title: 'Janeiro', releaseDate: `${year}-01-05` });
  addWork(repo, { title: 'Junho', releaseDate: `${year}-06-15` });
  addWork(repo, { title: 'Antigo', releaseDate: `${year - 2}-12-31` });
  const app = await buildAuthedServer(repo);
  const get = async (url) => (await app.inject(url)).json();

  const home = await get('/api/categories?preview=10');
  const page = await get('/api/movies?category=lancamentos&limit=2&page=2');

  const titles = (movies) => movies.map((movie) => movie.title);
  assert.equal(home.categories[0].id, 'lancamentos');
  assert.equal(home.categories[0].total, 3);
  assert.deepEqual(titles(home.categories[0].movies), ['Dezembro', 'Junho', 'Janeiro']);
  assert.deepEqual([page.total, titles(page.movies)], [3, ['Janeiro']]);
  await app.close();
});
