'use strict';

const DAY = 86400;
const MISSES_TO_SLEEP = 4;
const MISS_SPACING_S = 6 * DAY;
const SLEEPING_CHECK_DAYS = [30, 90, 180, 365];

const PHASE = { active: 'active', sleeping: 'sleeping', removed: 'removed' };

const checkAfterSleep = (sleptAt, stage) => sleptAt + SLEEPING_CHECK_DAYS[stage] * DAY;

const awake = (seeders, at) => ({
  phase: PHASE.active,
  seeders,
  misses: 0,
  stage: 0,
  sleptAt: null,
  nextCheckAt: at + MISS_SPACING_S,
});

const asleep = (misses, stage, sleptAt) => ({
  phase: PHASE.sleeping,
  seeders: 0,
  misses,
  stage,
  sleptAt,
  nextCheckAt: checkAfterSleep(sleptAt, stage),
});

function afterActiveMiss({ misses }, at) {
  const total = (misses ?? 0) + 1;
  if (total >= MISSES_TO_SLEEP) return asleep(total, 0, at);
  return { ...awake(0, at), misses: total };
}

function afterSleepingMiss(state) {
  const stage = state.stage + 1;
  if (stage < SLEEPING_CHECK_DAYS.length) return asleep(state.misses + 1, stage, state.sleptAt);
  return { ...state, phase: PHASE.removed, misses: state.misses + 1, nextCheckAt: null };
}

function nextState(state, seeders, at) {
  if (seeders > 0) return awake(seeders, at);
  if (at < (state.nextCheckAt ?? 0)) return null;
  return state.phase === PHASE.sleeping ? afterSleepingMiss(state) : afterActiveMiss(state, at);
}

module.exports = { nextState, PHASE, DAY, MISSES_TO_SLEEP, SLEEPING_CHECK_DAYS };
