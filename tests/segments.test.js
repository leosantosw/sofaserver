'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { openDb } = require('../src/db');
const { createRepo } = require('../src/db/repo');
const { classify } = require('../src/lib/classifier');
const { createSegments } = require('../src/segments');
const { createTheIntroDb } = require('../src/segments/theIntroDb');
const { pickSegments, EMPTY } = require('../src/segments/pick');
const { buildAuthedServer } = require('./authed');

const DAY_S = 86400;
const mark = (start_ms, end_ms, submission_count = 1) => ({ start_ms, end_ms, submission_count });
const COMPLETE = { group_duration_ms: 1397000, intro: [mark(10000, 100000)], credits: [mark(1330000, 1388000)] };
const PICKED = { intro: { start: 10, end: 100 }, credits: { start: 1330, end: null }, duration: 1397 };
const EPISODE = { tmdbId: 7, season: 2, episode: 3 };

function setup({ answers, tvdbId = async () => 70, client = true }) {
  const repo = createRepo(openDb(':memory:'));
  const asked = [];
  const warnings = [];
  let at = 1_000_000;
  const segments = createSegments({
    repo,
    log: { warn: (_, message) => warnings.push(message) },
    introDb: {
      async episode(query) {
        asked.push(query);
        const answer = answers.length > 1 ? answers.shift() : answers[0];
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
    tmdb: () => (client ? { tvdbId } : null),
    clock: () => at,
  });
  return { repo, asked, warnings, segments, advance: (seconds) => (at += seconds) };
}

test('times go out in seconds and credits near the end run to it', () => {
  assert.deepEqual(pickSegments(COMPLETE), PICKED);
});

test('credits with a scene afterwards keep their end', () => {
  const { credits } = pickSegments({ ...COMPLETE, credits: [mark(1301000, 1359000)] });
  assert.deepEqual(credits, { start: 1301, end: 1359 });
});

test('impossible marks are dropped', () => {
  const only = (part) => pickSegments({ group_duration_ms: 3472000, ...part });
  assert.equal(only({ intro: [mark(0, 0)] }).intro, null);
  assert.equal(only({ intro: [mark(0, 9000)] }).intro, null);
  assert.equal(only({ intro: [mark(0, 301000)] }).intro, null);
  assert.equal(only({ intro: [mark(5000, null)] }).intro, null);
  assert.equal(only({ intro: [mark(3000000, 3060000)] }).intro, null);
  assert.equal(only({ credits: [mark(423000, 472000)] }).credits, null);
  assert.equal(only({ credits: [mark(0, 0)] }).credits, null);
  assert.deepEqual(pickSegments({}), EMPTY);
});

test('the mark with more submissions wins', () => {
  const { intro } = pickSegments({ ...COMPLETE, intro: [mark(287000, 353000, 1), mark(485000, 550000, 25)] });
  assert.deepEqual(intro, { start: 485, end: 550 });
});

test('an intro without a start begins with the episode', () => {
  assert.deepEqual(pickSegments({ ...COMPLETE, intro: [mark(null, 165000)] }).intro, { start: 0, end: 165 });
});

test('a complete answer is kept for 30 days', async () => {
  const { segments, asked, advance } = setup({ answers: [COMPLETE] });
  assert.deepEqual(await segments.lookup(EPISODE), PICKED);
  advance(29 * DAY_S);
  assert.deepEqual(await segments.lookup(EPISODE), PICKED);
  assert.equal(asked.length, 1);
  advance(DAY_S);
  await segments.lookup(EPISODE);
  assert.equal(asked.length, 2);
});

test('an episode with nothing marked is asked again the next day', async () => {
  const { segments, asked, advance } = setup({ answers: [null, COMPLETE] });
  assert.deepEqual(await segments.lookup(EPISODE), EMPTY);
  await segments.lookup(EPISODE);
  assert.equal(asked.length, 1);
  advance(DAY_S);
  assert.deepEqual(await segments.lookup(EPISODE), PICKED);
});

test('a failure is not kept and falls back to the old times', async () => {
  const { segments, asked, warnings, advance } = setup({ answers: [new Error('HTTP 500'), COMPLETE, new Error('HTTP 500')] });
  assert.deepEqual(await segments.lookup(EPISODE), EMPTY);
  assert.deepEqual(await segments.lookup(EPISODE), PICKED);
  advance(31 * DAY_S);
  assert.deepEqual(await segments.lookup(EPISODE), PICKED);
  assert.equal(asked.length, 3);
  assert.equal(warnings.length, 2);
});

test('the lookup prefers the TVDB id, asked to TMDB only once', async () => {
  let calls = 0;
  const { segments, asked } = setup({ answers: [COMPLETE], tvdbId: async () => (calls++, 70) });
  await segments.lookup(EPISODE);
  await segments.lookup({ ...EPISODE, episode: 4 });
  assert.deepEqual(asked.map((query) => query.tvdbId), [70, 70]);
  assert.equal(calls, 1);
});

test('without a TVDB id the lookup goes on with the TMDB one', async () => {
  const failing = async () => { throw new Error('HTTP 500'); };
  for (const options of [{ client: false }, { tvdbId: async () => null }, { tvdbId: failing }]) {
    const { segments, asked } = setup({ answers: [COMPLETE], ...options });
    assert.deepEqual(await segments.lookup(EPISODE), PICKED);
    assert.deepEqual(asked, [{ tvdbId: null, ...EPISODE }]);
  }
});

test('a series without a TMDB match is not asked', async () => {
  const { segments, asked } = setup({ answers: [COMPLETE] });
  assert.deepEqual(await segments.lookup({ ...EPISODE, tmdbId: null }), EMPTY);
  assert.equal(asked.length, 0);
});

test('keeping times does not count as a catalog change', () => {
  const repo = createRepo(openDb(':memory:'));
  const before = repo.dataVersion();
  repo.saveEpisodeSegments(EPISODE, PICKED);
  assert.equal(repo.dataVersion(), before);
  repo.savePage('fake', [{ sourceId: 'a', infohash: null, name: 'Alfa 1080p', release: classify('Alfa 1080p') }]);
  assert.notEqual(repo.dataVersion(), before);
});

test('TheIntroDB gets one id and a 404 means nothing marked', async () => {
  const urls = [];
  const introDb = createTheIntroDb({ getJson: async (url) => (urls.push(url.search), COMPLETE) });
  await introDb.episode({ tvdbId: 70, ...EPISODE });
  await introDb.episode({ tvdbId: null, ...EPISODE });
  assert.deepEqual(urls, ['?tvdb_id=70&season=2&episode=3&details=true', '?tmdb_id=7&season=2&episode=3&details=true']);

  const failing = (status) => createTheIntroDb({ getJson: async () => { throw Object.assign(new Error('HTTP'), { status }); } });
  assert.equal(await failing(404).episode(EPISODE), null);
  await assert.rejects(failing(500).episode(EPISODE));
});

test('GET /api/series/:id/segments', async () => {
  const repo = createRepo(openDb(':memory:'));
  const name = 'Serie Alfa S02E03 1080p WEB-DL';
  repo.savePage('fake', [{ sourceId: 'a', infohash: null, name, release: classify(name) }]);
  const [work] = (repo.registerWorks(), repo.pendingWorks(1));
  repo.saveWork(work, { status: 'ok', match: { tmdbId: 7, title: 'Serie Alfa', releaseDate: '2020-01-01' } });
  const asked = [];
  const app = await buildAuthedServer(repo, { segments: { lookup: async (query) => (asked.push(query), PICKED) } });
  const [{ id }] = (await app.inject('/api/series')).json().series;

  const found = await app.inject(`/api/series/${id}/segments?season=2&episode=3`);
  assert.deepEqual(found.json(), PICKED);
  assert.deepEqual(asked, [EPISODE]);
  assert.equal((await app.inject(`/api/series/${id}/segments?season=2`)).statusCode, 400);
  assert.equal((await app.inject('/api/series/999/segments?season=2&episode=3')).statusCode, 404);
  assert.equal((await app.inject(`/api/movies/${id}/segments?season=2&episode=3`)).statusCode, 404);
  await app.close();
});
