'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const tracker = require('../src/sources/trackers/amigosShareClub');
const { classify } = require('../src/lib/classifier');

const TORRENT_BYTES = Buffer.from('d8:announce3:urle');
const DOWNLOAD_URL = 'https://amigos-share.club/api/v1/torrents/101/download/7?signature=abc';

const LISTED = {
  id: 101,
  name: 'Toy Story 5',
  title: 'Toy.Story.5.2026.English.Brazilian.1080p.WEB-DL.DDP5.1.H.264.DUAL-FRNcR',
  year: 2026,
  audio: 'Dual Áudio',
  size: 26801697545,
  seeders: 81,
  leechers: 2,
  info_hash: 'AB'.repeat(20),
  imdb_id: 'tt29355505',
  published_at: '2026-09-29T00:00:00+00:00',
  freeleech: true,
  download_url: DOWNLOAD_URL,
};

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeSite({ torrent = {}, hasMore = true, status = 200, problem = {}, download = () => new Response(TORRENT_BYTES, { headers: { 'content-type': 'application/x-bittorrent' } }) } = {}) {
  const requests = [];
  async function send(url, { headers }) {
    const { pathname, searchParams } = new URL(url);
    requests.push({ pathname, query: Object.fromEntries(searchParams), authorization: headers.Authorization });
    if (status !== 200) return json(problem, status);
    if (pathname.includes('/download')) return download();
    if (pathname === '/api/v1/torrents') return json({ data: [LISTED], meta: { has_more: hasMore, next_cursor: hasMore ? 'proximo' : null } });
    return json({ data: { ...LISTED, ...torrent } });
  }
  return { send, requests };
}

const credentials = { apiKey: 'asc_teste' };

test('one request lists the page, with the key in the header and everything an item needs', async () => {
  const site = fakeSite();
  const source = tracker.create(site, { credentials, content: 'movies' });

  const page = await source.fetchPage({ term: 'filmes', cursor: null });

  assert.deepEqual(source.terms, ['filmes']);
  assert.equal(page.nextCursor, 'proximo');
  assert.deepEqual(page.items.map(source.toItem), [
    {
      sourceId: '101',
      infohash: 'ab'.repeat(20),
      name: LISTED.title,
      sizeBytes: 26801697545,
      createdUnix: Date.parse('2026-09-29') / 1000,
      seeders: 81,
      leechers: 2,
      imdbId: 'tt29355505',
      language: 'dual',
    },
  ]);
  assert.deepEqual(site.requests, [{ pathname: '/api/v1/torrents', query: { 'categories[]': '4', per_page: '100' }, authorization: 'Bearer asc_teste' }]);
});

test('the next page goes by cursor, freeleech is a filter, and the last page ends the scan', async () => {
  const site = fakeSite({ hasMore: false });
  const source = tracker.create(site, { credentials, content: 'both', freeleechOnly: true });

  const page = await source.fetchPage({ term: 'series', cursor: 'proximo', limit: 12 });

  assert.deepEqual(source.terms, ['filmes', 'series']);
  assert.equal(page.nextCursor, null);
  assert.deepEqual(site.requests[0].query, { 'categories[]': '3', per_page: '12', cursor: 'proximo', freeleech: '1' });
});

test('release titles from the site give the season, the episode and the clean title', () => {
  const { toItem } = tracker.create(fakeSite(), { credentials });
  const read = (title) => {
    const release = classify(toItem({ ...LISTED, title }).name);
    return [release.type, release.title, release.season, release.episode];
  };

  assert.deepEqual(read('Harry.Potter.S01E02.English.Brazilian.1080p.HMAX.WEB-DL.DDP5.1.Atmos.H.265.DUAL-FRNcR'), ['series', 'Harry Potter', 1, 2]);
  assert.deepEqual(read('Pantanal.S01.Brazilian.1080p.GLBO.WEB-DL.AAC2.0.H.264-BiOMA'), ['series', 'Pantanal', 1, null]);
  assert.deepEqual(read('Mama.2013.English.Brazilian.1080p.AMZN.WEB-DL.DDP2.0.H.264.DUAL-BiOMA'), ['movie', 'Mama', null, null]);
});

test('without a release title, the name and the year are used', () => {
  const { toItem } = tracker.create(fakeSite(), { credentials });

  assert.equal(toItem({ ...LISTED, title: null }).name, 'Toy Story 5 2026');
});

test('the tracker declares itself private, by API key and within 30 requests per minute', () => {
  assert.equal(tracker.access, 'private');
  assert.equal(tracker.requiresApiKey, true);
  assert.equal(tracker.freeleechOnly, false);
  assert.ok(tracker.rps * 60 <= 30);
});

test('the .torrent is downloaded through the signed link of its detail', async () => {
  const site = fakeSite();
  const source = tracker.create(site, { credentials, freeleechOnly: true });

  assert.deepEqual(await source.torrentFile('101'), TORRENT_BYTES);
  assert.deepEqual(
    site.requests.map(({ pathname, query }) => [pathname, query]),
    [
      ['/api/v1/torrents/101', {}],
      ['/api/v1/torrents/101/download/7', { signature: 'abc' }],
    ]
  );
});

test('a torrent that is not freeleech is refused before the download, unless spending ratio is confirmed', async () => {
  const site = fakeSite({ torrent: { freeleech: false } });

  const source = tracker.create(site, { credentials, freeleechOnly: false });

  await assert.rejects(() => source.torrentFile('101'), { code: 'not_freeleech' });
  assert.equal(site.requests.length, 1);
  assert.deepEqual(await source.torrentFile('101', { spendRatio: true }), TORRENT_BYTES);
});

test('each refusal from the site has its own code', async () => {
  const codeFor = async (status, problem) => {
    const source = tracker.create(fakeSite({ status, problem }), { credentials });
    return source.torrentFile('101').then(
      () => null,
      ({ code, message }) => ({ code, message })
    );
  };

  assert.equal((await codeFor(401)).code, 'login');
  assert.equal((await codeFor(404)).code, 'gone');
  assert.deepEqual(await codeFor(403, { detail: 'Você atingiu o limite de downloads' }), { code: 'blocked', message: 'Você atingiu o limite de downloads' });
  assert.match((await codeFor(429)).message, /limite de consultas/);
  assert.equal((await codeFor(422, { detail: 'Campo desconhecido' })).message, 'o tracker respondeu HTTP 422: Campo desconhecido');
});

test('a page instead of the .torrent is an error, not a file', async () => {
  const source = tracker.create(fakeSite({ download: () => new Response('<html>', { headers: { 'content-type': 'text/html' } }) }), { credentials });

  await assert.rejects(() => source.torrentFile('101'), { code: 'unavailable' });
});

test('the key never leaves the site, and nothing is asked without one', async () => {
  const site = fakeSite({ torrent: { download_url: 'https://outro-site.com/arquivo' } });

  await assert.rejects(() => tracker.create(site, { credentials }).torrentFile('101'), { code: 'unavailable' });
  assert.equal(site.requests.length, 1);

  const keyless = fakeSite();
  await assert.rejects(() => tracker.create(keyless, {}).fetchPage({ term: 'filmes' }), { code: 'login' });
  assert.deepEqual(keyless.requests, []);
});
