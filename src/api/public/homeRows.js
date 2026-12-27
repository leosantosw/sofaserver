'use strict';

const ROW_SIZE = 12;
const MIN_PER_YEAR = 20;
const MIN_PER_GENRE = 10;
const MIN_LEFT_IN_GENRE = 6;
const RECENT_YEARS = 5;
const GOOD_RATING = 7;
const AVERAGE_RATING = 6.5;
const AGE_PENALTY = 0.03;

const KINDS = {
  movie: { label: 'Filmes', classicAge: 25, trustedVotes: 500 },
  series: { label: 'Séries', classicAge: 20, trustedVotes: 200 },
};

const GENRE_ROWS = [
  { id: 'acao', title: 'Ação e aventura', genres: ['Ação', 'Aventura', 'Action & Adventure'] },
  { id: 'comedia', title: 'Comédia', genres: ['Comédia'] },
  { id: 'terror', title: 'Terror', genres: ['Terror'] },
  { id: 'suspense', title: 'Suspense e mistério', genres: ['Thriller', 'Mistério'] },
  { id: 'ficcao', title: 'Ficção científica e fantasia', genres: ['Ficção científica', 'Fantasia', 'Sci-Fi & Fantasy'] },
  { id: 'animacao', title: 'Animação', genres: ['Animação'] },
  { id: 'romance', title: 'Romance', genres: ['Romance'] },
  { id: 'crime', title: 'Crime', genres: ['Crime'] },
  { id: 'drama', title: 'Drama', genres: ['Drama'] },
  { id: 'familia', title: 'Família', genres: ['Família', 'Kids'] },
  { id: 'guerra', title: 'Guerra e história', genres: ['Guerra', 'História', 'War & Politics'] },
  { id: 'documentario', title: 'Documentário', genres: ['Documentário'] },
  { id: 'musica', title: 'Música', genres: ['Música'] },
  { id: 'faroeste', title: 'Faroeste', genres: ['Faroeste'] },
];

const releaseYear = (work) => (work.release_date ? Number(work.release_date.slice(0, 4)) : null);

const descending = (score) => (a, b) => score(b) - score(a) || b.id - a.id;

const byRelease = (a, b) => b.release_date.localeCompare(a.release_date) || b.id - a.id;

const weightedRating = (work, trustedVotes) =>
  (work.votes * work.rating + trustedVotes * AVERAGE_RATING) / (work.votes + trustedVotes);

function newSeasons(works, seasons, isRelease, inYears) {
  const newest = new Map();
  for (const season of seasons) {
    if (!inYears(season.year)) continue;
    const known = newest.get(season.workId);
    if (!known || season.season > known.season) newest.set(season.workId, season);
  }
  return works
    .filter((work) => newest.has(work.id) && !isRelease(work))
    .sort((a, b) => newest.get(b.id).arrivedAt - newest.get(a.id).arrivedAt || (b.votes ?? 0) - (a.votes ?? 0) || b.id - a.id);
}

function candidateRows(works, seasons, type, { minVotes, now }) {
  const { label, classicAge, trustedVotes } = KINDS[type];
  const year = now.getFullYear();
  const enough = works.filter((work) => releaseYear(work) === year).length >= MIN_PER_YEAR;
  const firstYear = enough ? year : year - 1;
  const years = enough ? `${year}` : `${firstYear} e ${year}`;
  const inYears = (value) => value !== null && value >= firstYear && value <= year;
  const isRelease = (work) => inYears(releaseYear(work));

  const releases = works.filter(isRelease);
  const rated = works.filter((work) => work.rating !== null && work.votes >= minVotes);
  const quality = (work) => weightedRating(work, trustedVotes);
  const byQuality = descending(quality);
  const good = rated.filter((work) => work.rating >= GOOD_RATING && work.release_date).sort(byQuality);
  const isRated = new Set(rated);
  const fresh = (work) => (isRated.has(work) ? quality(work) - AGE_PENALTY * Math.max(0, year - (releaseYear(work) ?? year)) : -Infinity);
  const freshness = new Map(works.map((work) => [work.id, fresh(work)]));
  const byFreshness = (a, b) => {
    const [first, second] = [freshness.get(a.id), freshness.get(b.id)];
    return first === second ? b.id - a.id : second - first;
  };

  const genreRows = GENRE_ROWS.map(({ id, title, genres }) => ({
    id: `genero-${id}`,
    title,
    works: works.filter((work) => work.genres?.split(', ').some((genre) => genres.includes(genre))).sort(byFreshness),
    isGenre: true,
  })).filter((row) => row.works.length >= MIN_PER_GENRE);

  return [
    { id: 'lancamentos', title: `${label} de ${years}`, works: [...releases].sort(byRelease) },
    { id: 'temporadas', title: 'Novas temporadas', works: newSeasons(works, seasons, isRelease, inYears) },
    { id: 'populares', title: `Populares de ${years}`, works: rated.filter(isRelease).sort(descending((work) => work.votes)) },
    { id: 'novidades', title: 'Adicionados recentemente', works: [...works].sort(descending((work) => work.last_added)) },
    { id: 'melhores', title: `Melhores dos últimos ${RECENT_YEARS} anos`, works: good.filter((work) => releaseYear(work) >= year - RECENT_YEARS) },
    { id: 'classicos', title: 'Clássicos', works: good.filter((work) => releaseYear(work) <= year - classicAge) },
    ...genreRows,
  ];
}

function buildHomeRows(works, seasons, type, options) {
  const shown = new Set();
  const rows = [];
  for (const { isGenre, ...row } of candidateRows(works, seasons, type, options)) {
    const left = row.works.filter((work) => !shown.has(work.id));
    if (left.length < (isGenre ? MIN_LEFT_IN_GENRE : 1)) continue;
    left.slice(0, ROW_SIZE).forEach((work) => shown.add(work.id));
    rows.push({ ...row, works: left });
  }
  return rows;
}

const KNOWN_IDS = new Set([
  'lancamentos', 'temporadas', 'populares', 'novidades', 'melhores', 'classicos',
  ...GENRE_ROWS.map(({ id }) => `genero-${id}`),
]);

module.exports = { buildHomeRows, weightedRating, releaseYear, KINDS, KNOWN_IDS };
