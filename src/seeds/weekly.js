'use strict';

const TICK_MS = 60 * 1000;
const HOUR_MS = 60 * TICK_MS;
const WEEK_MS = 7 * 24 * HOUR_MS;
const RETRY_MS = 6 * HOUR_MS;
const SEEDS_STATE = 'seedCheck';

function createWeeklySeedCheck({ store, repo, runner, log, timers = globalThis, now = Date.now }) {
  let lastAttempt = null;

  const enabled = () => store.config().seeds.checkWeekly;

  function nextRunAt() {
    if (!enabled()) return null;
    const last = repo.readState(SEEDS_STATE);
    const afterLast = last ? Date.parse(last.finishedAt) + (last.reason ? RETRY_MS : WEEK_MS) : 0;
    const afterAttempt = lastAttempt ? lastAttempt + RETRY_MS : 0;
    return Math.max(afterLast, afterAttempt, now());
  }

  function tick() {
    try {
      const next = nextRunAt();
      if (next === null || next > now() || runner.status().running) return;
      lastAttempt = now();
      log.info('seeds', 'disparando a verificação semanal de seeds');
      runner.start('seeds', {});
    } catch (err) {
      log.error('seeds', err.message);
    }
  }

  const timer = timers.setInterval(tick, TICK_MS);
  timer.unref?.();

  function status() {
    const next = nextRunAt();
    return { last: repo.readState(SEEDS_STATE), nextRunAt: next && new Date(next).toISOString() };
  }

  return { status, stop: () => timers.clearInterval(timer) };
}

module.exports = { createWeeklySeedCheck, SEEDS_STATE };
