'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const source = require('../src/sources/trackers/hdrTorrents');
const { classify } = require('../src/lib/classifier');

const SITE = 'https://hdrtorrents.net';

const card = (slug, title, year, kind) => `
  <div class="col">
    <a href="${SITE}/${slug}/" class="media-card-link" title="${title} Torrent">
      <article class="media-card">
        <span class="cover-badge badge-tipo">${kind}</span>
        <h3 class="media-card-title"> ${title} <span class="media-card-year">(${year})</span> </h3>
      </article>
    </a>
  </div>`;

const download = (hash, label, dn) => `
  <div class="download-row">
    <div class="download-name">${label}</div>
    <a href="magnet:?xt=urn:btih:${hash}&amp;dn=${dn}&amp;tr=udp%3A%2F%2Ftracker%3A80">Magnet Link</a>
  </div>`;

const detail = (rows, size) => `<html><body><dl>${size ? `<div><dt>Tamanho</dt><dd>${size}</dd></div>` : ''}</dl>${rows}</body></html>`;

const PAGES = {
  [`${SITE}/`]: [card('filme-a', 'Filme A', 2026, 'Filmes'), card('serie-b', 'Serie B - 2ª Temporada', 2025, 'Séries'), card('desenho-c', 'Desenho C - 1ª Temporada', 2026, 'Desenhos')].join(''),
  [`${SITE}/pagina/2/`]: card('filme-d', 'Filme D', 2024, 'Desenhos'),
  [`${SITE}/filme-a/`]: detail(download('a'.repeat(40), 'DOWNLOAD TORRENT DUAL AUDIO', 'SITE.COM-.WEB-DL.1080P.-DUAL-AUDIO-.Filme+A+2026+WEB-DL+1080p'), '2.94 GB'),
  [`${SITE}/serie-b/`]: detail(
    download('b'.repeat(40), '01º E 02º EPISÓDIO DOWNLOAD TORRENT DUAL AUDIO', 'SITE.COM-.EPISODIO-01-E-02.WEB-DL.1080P') +
      download('c'.repeat(40), '03º EPISÓDIO DOWNLOAD TORRENT DUAL AUDIO', 'SITE.COM-.EPISODIO-03.WEB-DL.1080P'),
    null
  ),
  [`${SITE}/desenho-c/`]: detail(download('d'.repeat(40), '1ª TEMPORADA DOWNLOAD TORRENT DUBLADO', 'SITE.COM-.TEMPORADA-01.WEB-DL.1080P'), '8 GB'),
  [`${SITE}/filme-d/`]: detail(download('e'.repeat(40), 'DOWNLOAD TORRENT DUBLADO', 'SITE.COM-.Filme+D+2024+WEB-DL+1080p'), '1.5 GB'),
};

const setup = (settings) => {
  const calls = [];
  const http = {
    getText: async (url) => {
      calls.push(url);
      if (!(url in PAGES)) throw new Error(`unexpected page: ${url}`);
      return PAGES[url];
    },
  };
  return { calls, api: source.create(http, settings) };
};

test('a movie comes with title, year, size and language', async () => {
  const { api } = setup();
  const { items } = await api.fetchPage({ cursor: null });

  const item = api.toItem(items[0]);
  const release = classify(item.name);

  assert.deepEqual([release.type, release.title, release.year, release.resolution], ['movie', 'Filme A', 2026, '1080p']);
  assert.deepEqual([item.infohash, item.sizeBytes, item.language, item.seeders], ['a'.repeat(40), Math.round(2.94 * 1024 ** 3), 'dual', null]);
});

test('each episode of a series is its own torrent', async () => {
  const { api } = setup();
  const { items } = await api.fetchPage({ cursor: null });

  const episodes = items.slice(1, 3).map((item) => classify(item.name));

  assert.deepEqual(
    episodes.map(({ title, season, episode, episodeEnd }) => [title, season, episode, episodeEnd ?? null]),
    [['Serie B', 2, 1, 2], ['Serie B', 2, 3, null]]
  );
  assert.equal(items[1].sizeBytes, null);
});

test('a cartoon is a series only when it has a season', async () => {
  const { api } = setup();
  const first = await api.fetchPage({ cursor: null });
  const second = await api.fetchPage({ cursor: first.nextCursor });

  const types = [first.items[3], second.items[0]].map((item) => classify(item.name).type);

  assert.deepEqual(types, ['series', 'movie']);
});

test('with movies only, series pages are never opened', async () => {
  const { api, calls } = setup({ content: 'movies' });
  const { items } = await api.fetchPage({ cursor: null });

  assert.equal(items.length, 1);
  assert.deepEqual(calls, [`${SITE}/`, `${SITE}/filme-a/`]);
});
