'use strict';

const PLACEHOLDER_RE = /^(epis[oó]dio|episode)\s*\d+$/i;

const text = (value) => value?.trim() || null;

function toEpisode(raw) {
  const title = text(raw.name);
  return {
    episode: raw.episode_number,
    title: title && !PLACEHOLDER_RE.test(title) ? title : null,
    overview: text(raw.overview),
    stillPath: raw.still_path ?? null,
    minutes: raw.runtime || null,
    airDate: text(raw.air_date),
  };
}

const MAX_CAST = 12;

const toActor = (raw) => ({ name: raw.name, character: text(raw.character), photoPath: raw.profile_path ?? null });

const toCast = (credits) => (credits?.cast ?? []).slice(0, MAX_CAST).map(toActor);

const toSeason = ({ episodes = [], credits }) => ({
  episodes: episodes.map(toEpisode),
  cast: toCast(credits),
});

module.exports = { toSeason, toCast };
