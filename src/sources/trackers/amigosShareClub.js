'use strict';

const { PrivateSourceError } = require('../private/errors');

const BASE_URL = 'https://amigos-share.club';
const API_URL = `${BASE_URL}/api/v1/torrents`;
const PER_PAGE = 100;

const CATEGORIES = { filmes: 4, series: 3 };

const CONTENT_CATEGORIES = {
  movies: ['filmes'],
  series: ['series'],
  both: ['filmes', 'series'],
};

const LANGUAGE = { 'Dual Áudio': 'dual', 'Multi Áudio': 'dual', Dublado: 'dubbed', Legendado: 'subtitled' };

const TORRENT_FILE = /bittorrent|octet-stream/i;

const unixOf = (date) => {
  const time = Date.parse(date);
  return Number.isNaN(time) ? null : Math.floor(time / 1000);
};

function listUrl(term, cursor, { freeleechOnly, limit }) {
  const url = new URL(API_URL);
  url.searchParams.set('categories[]', String(CATEGORIES[term]));
  url.searchParams.set('per_page', String(Math.min(limit, PER_PAGE)));
  if (cursor) url.searchParams.set('cursor', cursor);
  if (freeleechOnly) url.searchParams.set('freeleech', '1');
  return url;
}

async function detailOf(res) {
  try {
    const { detail, title } = await res.json();
    return detail ?? title ?? null;
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
}

async function refusal(res) {
  if (res.status === 401) return new PrivateSourceError('login', 'o tracker recusou a chave de API');
  if (res.status === 404) return new PrivateSourceError('gone', 'o tracker não tem mais este torrent');
  if (res.status === 429) return new PrivateSourceError('unavailable', 'o limite de consultas por minuto do tracker foi atingido');

  const detail = await detailOf(res);
  if (res.status === 403) return new PrivateSourceError('blocked', detail ?? 'o tracker negou o acesso');
  return new PrivateSourceError('unavailable', [`o tracker respondeu HTTP ${res.status}`, detail].filter(Boolean).join(': '));
}

function createApi(http, apiKey) {
  async function get(url, accept) {
    if (!apiKey) throw new PrivateSourceError('login', 'cadastre a chave de API do tracker na página dele');
    if (new URL(url).origin !== BASE_URL) throw new PrivateSourceError('unavailable', 'o tracker indicou um endereço fora do site dele');

    const res = await http.send(url, { headers: { Authorization: `Bearer ${apiKey}`, Accept: accept } });
    if (!res.ok) throw await refusal(res);
    return res;
  }

  return {
    json: async (url) => (await get(url, 'application/json')).json(),
    async file(url) {
      const res = await get(url, 'application/x-bittorrent, application/json');
      if (!TORRENT_FILE.test(res.headers.get('content-type') ?? '')) {
        throw new PrivateSourceError('unavailable', 'o tracker não entregou um arquivo .torrent');
      }
      return Buffer.from(await res.arrayBuffer());
    },
  };
}

function toItem(raw) {
  return {
    sourceId: String(raw.id),
    infohash: raw.info_hash?.toLowerCase() ?? null,
    name: raw.title || [raw.name, raw.year].filter(Boolean).join(' '),
    sizeBytes: raw.size ?? null,
    createdUnix: unixOf(raw.published_at),
    seeders: raw.seeders ?? null,
    leechers: raw.leechers ?? null,
    imdbId: raw.imdb_id ?? null,
    language: LANGUAGE[raw.audio] ?? null,
  };
}

function create(http, settings = {}) {
  const api = createApi(http, settings.credentials?.apiKey);
  const { freeleechOnly } = settings;

  async function fetchPage({ term, cursor, limit = PER_PAGE }) {
    const { data, meta } = await api.json(listUrl(term, cursor, { freeleechOnly, limit }));
    return { items: data, nextCursor: meta.has_more ? meta.next_cursor : null };
  }

  async function torrentFile(sourceId, { spendRatio = false } = {}) {
    const { data } = await api.json(`${API_URL}/${sourceId}`);
    if (!spendRatio && !data.freeleech) {
      throw new PrivateSourceError('not_freeleech', 'o torrent não é freeleech');
    }
    return api.file(data.download_url);
  }

  return { terms: CONTENT_CATEGORIES[settings.content] ?? CONTENT_CATEGORIES.both, fetchPage, toItem, torrentFile };
}

module.exports = {
  name: 'amigos-share-club',
  site: BASE_URL,
  access: 'private',
  requiresApiKey: true,
  rps: 0.5,
  pages: 3,
  stopAfterQuietPages: 2,
  content: 'both',
  categories: CONTENT_CATEGORIES,
  freeleechOnly: false,
  rules: { requireYear: true },
  create,
};
