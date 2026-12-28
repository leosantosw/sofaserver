'use strict';

const { transaction } = require('./index');

const IS_CACHED = (hash) =>
  `EXISTS (SELECT 1 FROM debrid_cache c WHERE c.provider = @provider AND c.infohash = ${hash} AND c.cached = 1)`;

const TARGETS = `
  SELECT i.infohash, s.phase, s.seeders, s.misses, s.stage, s.slept_at AS sleptAt, s.next_check_at AS nextCheckAt
  FROM (SELECT DISTINCT infohash FROM item WHERE infohash IS NOT NULL) i
  LEFT JOIN seed_check s ON s.infohash = i.infohash
  WHERE (s.phase IS NULL OR s.phase = 'active' OR (s.phase = 'sleeping' AND s.next_check_at <= @at))
    AND NOT ${IS_CACHED('i.infohash')}
    AND NOT EXISTS (
      SELECT 1 FROM item p WHERE p.infohash = i.infohash AND p.source IN (SELECT value FROM json_each(@privateSources))
    )
  ORDER BY i.infohash
`;

const SAVE = `
  INSERT INTO seed_check (infohash, phase, seeders, misses, stage, slept_at, checked_at, next_check_at)
  VALUES (@infohash, @phase, @seeders, @misses, @stage, @sleptAt, @checkedAt, @nextCheckAt)
  ON CONFLICT (infohash) DO UPDATE SET
    phase = excluded.phase, seeders = excluded.seeders, misses = excluded.misses, stage = excluded.stage,
    slept_at = excluded.slept_at, checked_at = excluded.checked_at, next_check_at = excluded.next_check_at
`;

const COUNT_CACHED_SLEEPING = `SELECT COUNT(*) AS total FROM seed_check WHERE phase = 'sleeping' AND ${IS_CACHED('seed_check.infohash')}`;

const WAKE_CACHED = `
  UPDATE seed_check SET phase = 'active', misses = 0, stage = 0, slept_at = NULL, next_check_at = @at
  WHERE phase <> 'removed' AND misses > 0 AND ${IS_CACHED('seed_check.infohash')}
`;

const FORGET_ORPHANS = `
  DELETE FROM seed_check
  WHERE phase <> 'removed' AND NOT EXISTS (SELECT 1 FROM item i WHERE i.infohash = seed_check.infohash)
`;

const STATS = `
  SELECT COALESCE(SUM(phase = 'active' AND misses > 0), 0) AS seedless,
         COALESCE(SUM(phase = 'sleeping'), 0) AS sleeping,
         COALESCE(SUM(phase = 'removed'), 0) AS removed
  FROM seed_check
`;

function createSeeds(db) {
  const seedTargets = ({ provider, privateSources, at }) =>
    db.prepare(TARGETS).all({ provider: provider ?? '', privateSources: JSON.stringify(privateSources), at });

  function saveSeedStates(states) {
    const save = db.prepare(SAVE);
    const removeItems = db.prepare('DELETE FROM item WHERE infohash = ?');
    transaction(db, () => {
      for (const { infohash, phase, seeders, misses, stage, sleptAt, checkedAt, nextCheckAt } of states) {
        save.run({ infohash, phase, seeders, misses, stage, sleptAt, checkedAt, nextCheckAt });
        if (phase === 'removed') removeItems.run(infohash);
      }
    });
  }

  function wakeCachedSeeds(provider, at) {
    if (!provider) return 0;
    const { total } = db.prepare(COUNT_CACHED_SLEEPING).get({ provider });
    db.prepare(WAKE_CACHED).run({ provider, at });
    return total;
  }

  const forgetOrphanSeeds = () => db.prepare(FORGET_ORPHANS).run().changes;

  const seedStats = () => ({ ...db.prepare(STATS).get() });

  return { seedTargets, saveSeedStates, wakeCachedSeeds, forgetOrphanSeeds, seedStats };
}

module.exports = { createSeeds };
