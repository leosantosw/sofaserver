'use strict';

const { defineHtmlSource } = require('../html/defineHtmlSource');

const BASE_URL = 'https://hdrtorrents.net';

const SEASON_RE = /\btemporada\b/i;

const isSeries = (card) => card.kind === 'Séries' || SEASON_RE.test(card.title ?? '');

module.exports = defineHtmlSource({
  name: 'hdr-torrents',
  site: BASE_URL,
  access: 'public',
  rps: 1,
  pages: 10,
  stopAfterQuietPages: 2,
  content: 'both',
  rules: { requireYear: true },

  list: {
    url: (page) => (page === 1 ? `${BASE_URL}/` : `${BASE_URL}/pagina/${page}/`),
    rows: 'a.media-card-link',
    fields: { url: '@href', title: '.media-card-title', kind: '.badge-tipo' },
  },

  detail: {
    fields: { size: 'dt:contains("Tamanho") + dd' },
    magnets: '.download-row a[href^="magnet:"]',
  },

  kindOf: (card) => (isSeries(card) ? 'series' : 'movie'),

  nameOf: ({ card, release, context }) => {
    if (!card.title) return release;
    return isSeries(card) ? `${card.title}. ${context}. ${release}` : `${card.title}. ${release}`;
  },
});
