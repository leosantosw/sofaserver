'use strict';

const MIN_LENGTH_S = 10;
const MAX_INTRO_S = 300;
const INTRO_UNTIL = 0.5;
const CREDITS_FROM = 0.75;
const RUNS_TO_END_S = 15;

const EMPTY = { intro: null, credits: null, duration: null };

const seconds = (ms) => (Number.isFinite(ms) ? Math.round(ms / 100) / 10 : null);

const read = (list) =>
  (Array.isArray(list) ? list : []).map((raw) => ({
    start: seconds(raw.start_ms) ?? 0,
    end: seconds(raw.end_ms),
    votes: raw.submission_count ?? 0,
  }));

const mostVoted = (list) => list.reduce((best, item) => (!best || item.votes > best.votes ? item : best), null);

function pickIntro(list, duration) {
  const found = mostVoted(
    read(list).filter(({ start, end }) => {
      const length = end === null ? 0 : end - start;
      return length >= MIN_LENGTH_S && length <= MAX_INTRO_S && (duration === null || start < duration * INTRO_UNTIL);
    }),
  );
  return found && { start: found.start, end: found.end };
}

function pickCredits(list, duration) {
  if (duration === null) return null;
  const found = mostVoted(
    read(list).filter(({ start, end }) => start >= duration * CREDITS_FROM && (end ?? duration) - start >= MIN_LENGTH_S),
  );
  if (!found) return null;
  const runsToEnd = found.end === null || duration - found.end <= RUNS_TO_END_S;
  return { start: found.start, end: runsToEnd ? null : found.end };
}

function pickSegments(raw) {
  const duration = seconds(raw.group_duration_ms);
  return { intro: pickIntro(raw.intro, duration), credits: pickCredits(raw.credits, duration), duration };
}

module.exports = { pickSegments, EMPTY };
