'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const { pickSubtitles } = require('../src/debrid/subtitles');
const { subtitleLanguage } = require('../src/lib/subtitleLanguage');
const torbox = require('../src/debrid/torbox');
const { createRecent } = require('../src/debrid/torbox/recent');

const MOVIE = { id: 1, name: 'Filme.2024.1080p.mkv', season: null, episode: null };
const files = (...paths) => paths.map((path, index) => ({ id: index + 10, path }));
const namesOf = (subtitles) => subtitles.map(({ name }) => name);

test('o idioma sai do fim do nome do arquivo', () => {
  assert.equal(subtitleLanguage('Filme.2024.pt-BR'), 'pt-br');
  assert.equal(subtitleLanguage('2_English'), 'en');
  assert.equal(subtitleLanguage('Brazilian Portuguese'), 'pt-br');
  assert.equal(subtitleLanguage('por'), 'pt');
  assert.equal(subtitleLanguage('Filme.2024.1080p'), null);
  assert.equal(subtitleLanguage(null), null);
});

test('HI e legenda para surdos, nao hindi', () => {
  const [subtitle] = pickSubtitles(files('Filme/Subs/spa.HI.srt'), MOVIE);

  assert.equal(subtitle.language, 'es');
  assert.equal(subtitle.hearingImpaired, true);
  assert.equal(subtitleLanguage('hindi'), 'hi');
});

test('palavra do titulo nao vira idioma na legenda com o nome do video', () => {
  const video = { ...MOVIE, name: 'It.2017.mkv' };

  const [subtitle] = pickSubtitles(files('It.2017.srt'), video);

  assert.equal(subtitle.language, null);
});

test('portugues primeiro, uma por idioma, no maximo quatro', () => {
  const picked = pickSubtitles(
    files('S/ita.srt', 'S/eng.srt', 'S/fre.srt', 'S/por.forced.srt', 'S/por.srt', 'S/eng.SDH.srt', 'S/ger.srt', 'S/leia.txt', 'S/por.ass'),
    MOVIE,
  );

  assert.deepEqual(namesOf(picked), ['por.srt', 'eng.srt', 'ita.srt', 'fre.srt']);
});

test('a legenda com o nome do video vem antes das soltas', () => {
  const picked = pickSubtitles(files('S/por.srt', 'Filme.2024.1080p.en.srt'), MOVIE);

  assert.deepEqual(namesOf(picked), ['Filme.2024.1080p.en.srt', 'por.srt']);
});

test('no pacote, so as legendas do episodio escolhido', () => {
  const video = { id: 2, name: 'Serie.S01E02.mkv', season: 1, episode: 2 };
  const all = files('Serie.S01E01.srt', 'Serie.S01E02.srt', 'Subs/Serie.S01E02/2_English.srt', 'Subs/Serie.S01E01/2_English.srt', 'L/S01E02 por.srt', 'eng.srt');

  const picked = pickSubtitles(all, video, { pack: true });

  assert.deepEqual(namesOf(picked).sort(), ['2_English.srt', 'S01E02 por.srt', 'Serie.S01E02.srt'].sort());
  assert.equal(picked.find(({ name }) => name === '2_English.srt').id, 12);
});

test('link de legenda recusado nao derruba o video', async () => {
  const hash = 'ac3ee9395349ad9a0b6ef13e1520511a6b9ee2b2';
  const torrent = {
    id: 7,
    hash,
    download_finished: true,
    download_present: true,
    files: [
      { id: 1, name: 'F/Filme.mkv', short_name: 'Filme.mkv', size: 9 },
      { id: 2, name: 'F/Filme.pt-BR.srt', short_name: 'Filme.pt-BR.srt', size: 1 },
      { id: 3, name: 'F/Filme.en.srt', short_name: 'Filme.en.srt', size: 1 },
    ],
  };
  const fetch = async (url) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith('/mylist')) return Response.json({ success: true, data: [torrent] });
    if (searchParams.get('file_id') === '2') return Response.json({ success: false, detail: 'recusado' }, { status: 500 });
    return Response.json({ success: true, data: `https://cdn/${searchParams.get('file_id')}` });
  };
  const debrid = torbox.create({ token: 't', fetch, wait: async () => {}, recent: createRecent() });

  const result = await debrid.status(hash);

  assert.equal(result.url, 'https://cdn/1');
  assert.deepEqual(result.subtitles.map(({ language, url }) => [language, url]), [['en', 'https://cdn/3']]);
});
