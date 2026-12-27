'use strict';

const { weightedRating, releaseYear, KINDS } = require('./homeRows');

const GENRE_WEIGHT = 10;
const YEAR_WEIGHT = 0.05;
const MAX_YEAR_GAP = 40;

const genresOf = (work) => new Set((work.genres ?? '').split(', ').filter(Boolean));

function genreOverlap(first, second) {
  const shared = [...first].filter((genre) => second.has(genre)).length;
  return shared / (first.size + second.size - shared);
}

const qualityOf = (work) => (work.rating === null ? 0 : weightedRating(work, KINDS[work.type].trustedVotes));

function yearGap(first, second) {
  const [a, b] = [releaseYear(first), releaseYear(second)];
  return a === null || b === null ? MAX_YEAR_GAP : Math.min(MAX_YEAR_GAP, Math.abs(a - b));
}

function similarWorks(work, works, limit) {
  const genres = genresOf(work);
  if (!genres.size) return [];

  return works
    .filter((other) => other.id !== work.id && other.poster_path)
    .map((other) => ({ other, overlap: genreOverlap(genres, genresOf(other)) }))
    .filter(({ overlap }) => overlap > 0)
    .map(({ other, overlap }) => ({ other, score: overlap * GENRE_WEIGHT + qualityOf(other) - yearGap(work, other) * YEAR_WEIGHT }))
    .sort((a, b) => b.score - a.score || b.other.id - a.other.id)
    .slice(0, limit)
    .map(({ other }) => other);
}

module.exports = { similarWorks };
