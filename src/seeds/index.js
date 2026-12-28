'use strict';

const { nextState, PHASE } = require('./lifecycle');
const { loadTrackers } = require('./trackerLists');
const { scanSeeds } = require('./scan');

const LISTS_STATE = 'trackerLists';
const MIN_ANSWERS = 10;
const MIN_KNOWN_ALIVE = 20;
const MAX_SUDDEN_LOSS = 0.4;

const REASON = {
  noLists: 'seeds-no-lists',
  fewTrackers: 'seeds-few-trackers',
  suddenLoss: 'seeds-sudden-loss',
};

const now = () => Math.floor(Date.now() / 1000);

function lostTooMany(targets, seeders) {
  const wereAlive = targets.filter((target) => target.seeders > 0);
  if (wereAlive.length < MIN_KNOWN_ALIVE) return false;
  const lost = wereAlive.filter((target) => !seeders.has(target.infohash)).length;
  return lost / wereAlive.length > MAX_SUDDEN_LOSS;
}

function invalidReason(targets, { seeders, answered }) {
  if (answered < MIN_ANSWERS) return REASON.fewTrackers;
  return lostTooMany(targets, seeders) ? REASON.suddenLoss : null;
}

function decideStates(targets, { seeders, answers }, { countMisses, at }) {
  return targets
    .filter(({ infohash }) => seeders.has(infohash) || (countMisses && answers.get(infohash) >= MIN_ANSWERS))
    .map((target) => ({ target, state: nextState(target, seeders.get(target.infohash) ?? 0, at) }))
    .filter(({ state }) => state);
}

const countChanges = (changes, from, to) =>
  changes.filter(({ target, state }) => (target.phase ?? PHASE.active) === from && state.phase === to).length;

async function checkSeeds({
  repo,
  provider,
  privateSources,
  getText,
  scan = scanSeeds,
  log,
  signal,
  at = now(),
  onStart = () => {},
  onTracker = () => {},
  onWarn = () => {},
}) {
  repo.forgetOrphanSeeds();
  const wokenByCache = repo.wakeCachedSeeds(provider, at);
  const targets = repo.seedTargets({ provider, privateSources, at });
  const summary = { torrents: targets.length, trackers: 0, answered: 0, seeded: 0, seedless: 0, slept: 0, woke: wokenByCache, removed: 0 };
  if (!targets.length) return { ...summary, reason: null };

  const { lists, trackers } = await loadTrackers({ getText, saved: repo.readState(LISTS_STATE) ?? {}, onWarn, signal });
  if (!trackers.length) return { ...summary, reason: REASON.noLists };
  repo.writeState(LISTS_STATE, lists);

  onStart({ trackers: trackers.length, torrents: targets.length });
  const result = await scan({ hashes: targets.map((target) => target.infohash), trackers, signal, onTracker, onFailure: (url, err) => log.debug('seeds', `${new URL(url).host}: ${err.message}`) });
  if (result.ignored) onWarn(`trackers ignorados por informar seeds que não existem: ${result.ignored}`);

  const reason = invalidReason(targets, result);
  const changes = decideStates(targets, result, { countMisses: !reason, at });
  repo.saveSeedStates(changes.map(({ target, state }) => ({ ...state, infohash: target.infohash, checkedAt: at })));

  return {
    ...summary,
    trackers: trackers.length,
    answered: result.answered,
    seeded: result.seeders.size,
    seedless: targets.length - result.seeders.size,
    slept: countChanges(changes, PHASE.active, PHASE.sleeping),
    woke: wokenByCache + countChanges(changes, PHASE.sleeping, PHASE.active),
    removed: countChanges(changes, PHASE.sleeping, PHASE.removed),
    reason,
  };
}

module.exports = { checkSeeds, REASON };
