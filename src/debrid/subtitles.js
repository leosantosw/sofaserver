'use strict';

const { matchable } = require('../lib/classifier/normalize');
const { parseSeries } = require('../lib/classifier/series');
const { subtitleLanguage } = require('../lib/subtitleLanguage');

const MAX_SUBTITLES = 4;
const LANGUAGE_PRIORITY = ['pt-br', 'pt', 'pt-pt', 'en'];
const SUBTITLE_EXT = /\.(srt|vtt)$/i;
const FORCED = /(^|[\W_])(forced|for[cç]ad[oa]s?)([\W_]|$)/i;
const HEARING_IMPAIRED = /(^|[\W_])(sdh|hi|cc)([\W_]|$)/i;

const stemOf = (name) => name.replace(/\.[^.]+$/, '').toLowerCase();

const rankOf = (language) => {
  const rank = LANGUAGE_PRIORITY.indexOf(language);
  return rank === -1 ? LANGUAGE_PRIORITY.length : rank;
};

const byPreference = (a, b) =>
  Number(b.paired) - Number(a.paired) ||
  rankOf(a.language) - rankOf(b.language) ||
  Number(a.forced) - Number(b.forced) ||
  Number(a.hearingImpaired) - Number(b.hearingImpaired);

function suffixAfter(stem, videoStem) {
  if (stem === videoStem) return '';
  return stem.startsWith(videoStem) && /^[\W_]/.test(stem.slice(videoStem.length)) ? stem.slice(videoStem.length) : null;
}

function describe(file, videoStem) {
  const segments = file.path.split(/[\\/]/);
  const name = segments.pop();
  const stem = stemOf(name);
  const suffix = suffixAfter(stem, videoStem);
  const descriptor = suffix ?? stem;

  return {
    id: file.id,
    name,
    path: file.path,
    format: SUBTITLE_EXT.exec(name)[1].toLowerCase(),
    language: subtitleLanguage(descriptor),
    forced: FORCED.test(descriptor),
    hearingImpaired: HEARING_IMPAIRED.test(descriptor),
    paired: suffix !== null || segments.some((folder) => folder.toLowerCase() === videoStem),
  };
}

function isOfEpisode(subtitle, video) {
  const { season, episode } = parseSeries(matchable(subtitle.path));
  return episode !== null && episode === video.episode && (season === null || video.season === null || season === video.season);
}

function firstOfEachLanguage(subtitles) {
  const seen = new Set();
  return subtitles.filter(({ language }) => {
    if (language && seen.has(language)) return false;
    seen.add(language);
    return true;
  });
}

function pickSubtitles(files, video, { pack = false } = {}) {
  const videoStem = stemOf(video.name);
  const candidates = files
    .filter((file) => SUBTITLE_EXT.test(file.path))
    .map((file) => describe(file, videoStem))
    .filter((subtitle) => subtitle.paired || !pack || isOfEpisode(subtitle, video))
    .sort(byPreference);

  return firstOfEachLanguage(candidates)
    .slice(0, MAX_SUBTITLES)
    .map(({ id, name, language, format, forced, hearingImpaired }) => ({ id, name, language, format, forced, hearingImpaired }));
}

module.exports = { pickSubtitles };
