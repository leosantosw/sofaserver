'use strict';

const { randomBytes } = require('node:crypto');
const { openUdpTracker } = require('./udpTracker');
const { openHttpTracker } = require('./httpTracker');

const LEADERS = new Set(['tracker.opentrackr.org', 'open.stealth.si', 'open.demonii.com', 'tracker.torrent.eu.org']);
const PARALLEL = 60;
const MAX_FAILURES = 3;
const BATCH_PAUSE_MS = 80;
const TRACKER_LIMIT_MS = 60000;
const DECOYS = 10;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isLeader = (url) => LEADERS.has(new URL(url).hostname);

const openTracker = (url) => (url.startsWith('udp:') ? openUdpTracker(url) : openHttpTracker(url));

async function inventsSeeds(client) {
  const decoys = Array.from({ length: DECOYS }, () => randomBytes(20).toString('hex'));
  const answer = await client.scrape(decoys);
  return [...answer.values()].some((seeders) => seeders > 0);
}

async function inParallel(items, limit, run) {
  const queue = [...items];
  const worker = async () => {
    while (queue.length) await run(queue.shift());
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

async function scanSeeds({ hashes, trackers, open = openTracker, onTracker = () => {}, onFailure = () => {}, signal, wait = sleep }) {
  const seeders = new Map();
  const answers = new Map(hashes.map((hash) => [hash, 0]));
  let answered = 0;
  let ignored = 0;

  function record(batch) {
    for (const [hash, count] of batch) {
      answers.set(hash, answers.get(hash) + 1);
      if (count > 0) seeders.set(hash, Math.max(count, seeders.get(hash) ?? 0));
    }
  }

  async function askAll(client, url) {
    const deadline = Date.now() + TRACKER_LIMIT_MS;
    let position = 0;
    let failures = 0;
    while (position < hashes.length && failures < MAX_FAILURES && Date.now() < deadline) {
      signal?.throwIfAborted();
      const batch = [];
      while (position < hashes.length && batch.length < client.batchSize) {
        const hash = hashes[position++];
        if (!seeders.has(hash)) batch.push(hash);
      }
      if (!batch.length) return;
      try {
        record(await client.scrape(batch));
        failures = 0;
      } catch (err) {
        failures++;
        onFailure(url, err);
      }
      await wait(BATCH_PAUSE_MS);
    }
  }

  async function scanTracker(url) {
    signal?.throwIfAborted();
    let client = null;
    try {
      client = await open(url);
      if (await inventsSeeds(client)) {
        ignored++;
        return;
      }
      answered++;
      await askAll(client, url);
    } catch (err) {
      if (signal?.aborted) throw err;
      onFailure(url, err);
    } finally {
      client?.close();
      onTracker({ seeded: seeders.size });
    }
  }

  await inParallel(trackers.filter(isLeader), PARALLEL, scanTracker);
  await inParallel(trackers.filter((url) => !isLeader(url)), PARALLEL, scanTracker);
  signal?.throwIfAborted();

  return { seeders, answers, answered, ignored };
}

module.exports = { scanSeeds };
