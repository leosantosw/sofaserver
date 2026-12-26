'use strict';

const ALIASES = {
  'pt-br': ['ptbr', 'pob', 'brazilian', 'brazil', 'brasil', 'brasileiro'],
  'pt-pt': [],
  pt: ['por', 'portuguese', 'portugues', 'português'],
  en: ['eng', 'english', 'ingles', 'inglês', 'en-us', 'en-gb'],
  es: ['spa', 'spanish', 'espanol', 'español', 'espanhol', 'latino', 'es-419'],
  fr: ['fra', 'fre', 'french', 'francais', 'français'],
  de: ['deu', 'ger', 'german', 'deutsch'],
  it: ['ita', 'italian', 'italiano'],
  ja: ['jpn', 'japanese'],
  ko: ['kor', 'korean'],
  zh: ['zho', 'chi', 'chinese', 'mandarin'],
  ru: ['rus', 'russian'],
  hi: ['hin', 'hindi'],
};

const AMBIGUOUS_CODES = new Set(['hi']);
const SEPARATORS = /[._\-\s()[\]{}+]+/;
const TRAILING_TOKENS = 4;

const CANONICAL = new Map(
  Object.entries(ALIASES).flatMap(([code, aliases]) => [
    ...(AMBIGUOUS_CODES.has(code) ? [] : [[code, code]]),
    ...aliases.map((alias) => [alias, code]),
  ]),
);

function subtitleLanguage(text) {
  const tokens = String(text ?? '').toLowerCase().split(SEPARATORS).filter(Boolean).slice(-TRAILING_TOKENS);

  for (let index = tokens.length - 1; index >= 0; index--) {
    const pair = index > 0 ? CANONICAL.get(`${tokens[index - 1]}-${tokens[index]}`) : null;
    const found = pair ?? CANONICAL.get(tokens[index]);
    if (!found) continue;
    return found === 'pt' && tokens.some((token) => CANONICAL.get(token) === 'pt-br') ? 'pt-br' : found;
  }
  return null;
}

module.exports = { subtitleLanguage };
