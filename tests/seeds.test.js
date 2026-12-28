'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const dgram = require('node:dgram');

const baseConfig = require('../src/config');
const { openDb } = require('../src/db');
const { createRepo } = require('../src/db/repo');
const { runSeedCheck } = require('../src/job/pipeline');
const { createScheduler } = require('../src/job/scheduler');
const { silentLogger: log } = require('../src/lib/logger');
const { checkSeeds } = require('../src/seeds');
const { decodeBencode } = require('../src/seeds/bencode');
const { readSeeders } = require('../src/seeds/httpTracker');
const { nextState, DAY } = require('../src/seeds/lifecycle');
const { isPublicAddress, resolvePublic } = require('../src/seeds/publicAddress');
const { scanSeeds } = require('../src/seeds/scan');
const { loadTrackers, LISTS } = require('../src/seeds/trackerLists');
const { createWeeklySeedCheck } = require('../src/seeds/weekly');
const { buildAuthedServer } = require('./authed');

const START = 1_800_000_000;
const WEEK = 7 * DAY;
const hash = (n) => String(n).padStart(40, '0');

const item = (n, { title = `Filme ${n}`, seeders = 1, sourceId = `id-${n}` } = {}) => ({
  sourceId,
  infohash: hash(n),
  name: title,
  seeders,
  release: { canonical: title, title, year: 2024, type: 'movie', season: null, episode: null, resolution: null, source: null, videoCodec: null, audio: [], hdr: [] },
});

function setup(items = [item(1)], source = 'publico') {
  const db = openDb(':memory:');
  const repo = createRepo(db);
  repo.savePage(source, items);
  repo.registerWorks();
  db.exec("UPDATE work SET status = 'ok'");
  return { db, repo };
}

const listing = async () => 'udp://a.example:1/announce\n\nudp://b.example:1/announce';

const scanWith = (alive, { answered = 50 } = {}) => {
  const asked = [];
  const scan = async ({ hashes }) => {
    asked.push(hashes);
    return {
      seeders: new Map(hashes.filter((value) => alive.includes(value)).map((value) => [value, 5])),
      answers: new Map(hashes.map((value) => [value, answered])),
      answered,
      ignored: 0,
    };
  };
  return { scan, asked };
};

const check = (repo, alive, at, over = {}) =>
  checkSeeds({ repo, provider: 'torbox', privateSources: ['privado'], getText: listing, log, at, scan: scanWith(alive, over).scan, ...over });

async function sleepAll(repo) {
  for (let week = 0; week < 4; week++) await check(repo, [], START + week * WEEK);
  return START + 3 * WEEK;
}

const titles = (repo) => repo.homeWorks('movie').map((work) => work.title);

test('some da lista só na quarta semana seguida sem seed', async () => {
  const { repo } = setup();

  for (let week = 0; week < 3; week++) await check(repo, [], START + week * WEEK);
  assert.deepEqual(titles(repo), ['Filme 1']);

  const last = await check(repo, [], START + 3 * WEEK);
  assert.equal(last.slept, 1);
  assert.deepEqual(titles(repo), []);
  assert.equal(repo.searchWorks({ query: 'filme' }).total, 0);
  assert.equal(repo.stats()[0].total, 1);
});

test('verificar várias vezes no mesmo dia conta uma vez só', async () => {
  const { repo } = setup();

  for (let hour = 0; hour < 6; hour++) await check(repo, [], START + hour * 3600);

  assert.deepEqual(repo.seedStats(), { seedless: 1, sleeping: 0, removed: 0 });
});

test('achar seed zera a contagem', async () => {
  const { repo } = setup();
  for (let week = 0; week < 3; week++) await check(repo, [], START + week * WEEK);

  await check(repo, [hash(1)], START + 3 * WEEK);
  await check(repo, [], START + 4 * WEEK);

  assert.deepEqual(titles(repo), ['Filme 1']);
});

test('adormecido é verificado após 1, 3, 6 e 12 meses e só então apagado', async () => {
  const { repo } = setup();
  const sleptAt = await sleepAll(repo);

  for (const days of [30, 90, 180, 365]) {
    assert.equal((await check(repo, [], sleptAt + days * DAY - 1)).torrents, 0);
    assert.equal(repo.stats()[0].total, 1);
    assert.equal((await check(repo, [], sleptAt + days * DAY)).torrents, 1);
  }

  assert.deepEqual(repo.stats(), []);
  assert.deepEqual(repo.seedStats(), { seedless: 0, sleeping: 0, removed: 1 });
  assert.equal(repo.savePage('publico', [item(1)]), 0);
  assert.deepEqual(repo.stats(), []);
});

test('adormecido que ganha seed volta com a data original', async () => {
  const { db, repo } = setup();
  db.exec('UPDATE item SET created_at = 123');
  const sleptAt = await sleepAll(repo);

  const run = await check(repo, [hash(1)], sleptAt + 30 * DAY);

  assert.equal(run.woke, 1);
  assert.equal(repo.homeWorks('movie')[0].last_added, 123);
});

test('atualizar o catálogo não acorda nem duplica o adormecido', async () => {
  const { repo } = setup();
  await sleepAll(repo);

  assert.equal(repo.savePage('publico', [item(1)]), 0);
  assert.equal(repo.savePage('outro', [item(1)]), 0);

  assert.deepEqual(titles(repo), []);
});

test('em cache não é verificado, e entrar em cache acorda', async () => {
  const { repo } = setup();
  await sleepAll(repo);
  repo.saveCacheAnswers('torbox', { [hash(1)]: true });

  const run = await check(repo, [], START + 5 * WEEK);

  assert.equal(run.torrents, 0);
  assert.equal(run.woke, 1);
  assert.deepEqual(titles(repo), ['Filme 1']);
});

test('torrent de tracker privado nunca é consultado', async () => {
  const { repo } = setup([item(1)], 'privado');
  repo.savePage('publico', [item(1), item(2)]);
  const { scan, asked } = scanWith([]);

  await check(repo, [], START, { scan });

  assert.deepEqual(asked, [[hash(2)]]);
});

test('some só a cópia adormecida; a obra sem cópia ainda abre', async () => {
  const { repo } = setup([item(1, { title: 'Filme' }), item(2, { title: 'Filme' })]);
  for (let week = 0; week < 4; week++) await check(repo, [hash(2)], START + week * WEEK);
  const [work] = repo.homeWorks('movie');
  assert.deepEqual(repo.listTorrents(work.id).map((row) => row.infohash), [hash(2)]);

  for (let week = 4; week < 8; week++) await check(repo, [], START + week * WEEK);

  const app = await buildAuthedServer(repo);
  const response = await app.inject(`/api/movies/${work.id}`);
  await app.close();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().torrents, []);
});

test('adormecido não ganha a disputa por seeders de uma cópia viva', async () => {
  const { repo } = setup([item(1, { title: 'Filme', seeders: 300 })]);
  await sleepAll(repo);
  const rules = { dedupe: 'seeders' };

  assert.equal(repo.savePage('publico', [item(2, { title: 'Filme', seeders: 2 })], rules), 1);
  repo.applyRules('publico', rules);

  assert.deepEqual(titles(repo), ['Filme']);
});

test('poucos trackers: ninguém perde ponto, mas quem tem seed é salvo', async () => {
  const { repo } = setup([item(1), item(2)]);

  const run = await check(repo, [hash(2)], START, { answered: 3 });

  assert.equal(run.reason, 'seeds-few-trackers');
  assert.equal(repo.seedStats().seedless, 0);
});

test('perda repentina de seeds não conta', async () => {
  const items = Array.from({ length: 30 }, (_, n) => item(n));
  const { repo } = setup(items);
  await check(repo, items.map((row) => row.infohash), START);

  const run = await check(repo, [], START + WEEK);

  assert.equal(run.reason, 'seeds-sudden-loss');
  assert.equal(repo.seedStats().seedless, 0);
});

test('hash que poucos trackers responderam fica como está', () => {
  const state = { phase: 'active', misses: 3, nextCheckAt: START + DAY };

  assert.equal(nextState(state, 0, START), null);
  assert.equal(nextState(state, 0, START + DAY).phase, 'sleeping');
});

test('lista que falha usa a última que funcionou e avisa', async () => {
  const warnings = [];
  const getText = async (url) => {
    if (url === LISTS[0].url) throw new Error('HTTP 500');
    if (url === LISTS[1].url) return '<html>fora do ar</html>';
    return 'udp://novo.example:1/announce\nwss://web.example/announce\nlixo';
  };

  const { trackers } = await loadTrackers({ getText, saved: { [LISTS[0].name]: ['udp://salvo.example:1'] }, onWarn: (text) => warnings.push(text) });

  assert.deepEqual(trackers.toSorted(), ['udp://novo.example:1/announce', 'udp://salvo.example:1']);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.some((text) => text.includes('usando a última que funcionou')));
});

test('sem nenhuma lista a verificação não conta', async () => {
  const { repo } = setup();

  const run = await check(repo, [], START, { getText: async () => '' });

  assert.equal(run.reason, 'seeds-no-lists');
  assert.equal(repo.seedStats().seedless, 0);
});

const fakeTracker = (seedersOf, asked = []) => ({
  batchSize: 2,
  async scrape(hashes) {
    asked.push(...hashes);
    return new Map(hashes.map((value) => [value, seedersOf(value)]));
  },
  close() {},
});

const noWait = async () => {};

test('quem já tem seed não é perguntado de novo aos demais trackers', async () => {
  const asked = [];
  const open = async (url) => (url.includes('opentrackr') ? fakeTracker((value) => (value === hash(1) ? 9 : 0)) : fakeTracker(() => 0, asked));

  const result = await scanSeeds({ hashes: [hash(1), hash(2)], trackers: ['udp://x.example:1', 'udp://tracker.opentrackr.org:1337/announce'], open, wait: noWait });

  assert.equal(result.seeders.get(hash(1)), 9);
  assert.ok(!asked.includes(hash(1)) && asked.includes(hash(2)));
  assert.equal(result.answered, 2);
});

test('tracker que inventa seeds é ignorado e o que falha não derruba os outros', async () => {
  const open = async (url) => {
    if (url.includes('fora')) throw new Error('sem resposta');
    return fakeTracker(() => (url.includes('mente') ? 4 : 0));
  };

  const result = await scanSeeds({ hashes: [hash(1)], trackers: ['udp://mente.example:1', 'udp://fora.example:1', 'udp://bom.example:1'], open, wait: noWait });

  assert.equal(result.ignored, 1);
  assert.equal(result.answered, 1);
  assert.equal(result.seeders.size, 0);
});

test('cancelar interrompe a varredura', async () => {
  const signal = AbortSignal.abort();

  await assert.rejects(scanSeeds({ hashes: [hash(1)], trackers: ['udp://x.example:1'], open: async () => fakeTracker(() => 0), signal, wait: noWait }));
});

test('lê a resposta de um tracker HTTP e rejeita a inválida', () => {
  const key = Buffer.from(hash(1), 'hex');
  const body = Buffer.concat([Buffer.from('d5:filesd20:'), key, Buffer.from('d8:completei7e10:downloadedi9e10:incompletei1eeee')]);

  assert.deepEqual([...readSeeders(body, [hash(1), hash(2)])], [[hash(1), 7]]);
  assert.throws(() => readSeeders(Buffer.from('d14:failure reason2:noe'), [hash(1)]));
  assert.throws(() => decodeBencode(Buffer.from('d5:files')));
  assert.throws(() => decodeBencode(Buffer.from('99:curto')));
});

test('endereço interno nunca é consultado', async () => {
  for (const address of ['127.0.0.1', '10.0.0.5', '192.168.0.1', '172.20.1.1', '169.254.169.254', '::1']) assert.equal(isPublicAddress(address), false);
  assert.equal(isPublicAddress('93.158.213.92'), true);
  await assert.rejects(resolvePublic('127.0.0.1'));
});

test('protocolo UDP: conecta, consulta e lê os seeders', async (t) => {
  const server = dgram.createSocket('udp4');
  server.on('message', (message, { port, address }) => {
    const transaction = message.subarray(12, 16);
    const isConnect = message.readUInt32BE(8) === 0;
    const connect = Buffer.concat([Buffer.alloc(4), transaction, Buffer.from('0102030405060708', 'hex')]);
    const scrape = Buffer.concat([Buffer.from([0, 0, 0, 2]), transaction, Buffer.from([0, 0, 0, 6, 0, 0, 0, 1, 0, 0, 0, 2])]);
    server.send(isConnect ? connect : scrape, port, address);
  });
  await new Promise((resolve) => server.bind(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  t.mock.method(require('node:net').BlockList.prototype, 'check', () => false);
  const { openUdpTracker } = require('../src/seeds/udpTracker');

  const tracker = await openUdpTracker(`udp://127.0.0.1:${server.address().port}/announce`);
  const answer = await tracker.scrape([hash(1)]);
  tracker.close();

  assert.deepEqual([...answer], [[hash(1), 6]]);
});

const config = { ...baseConfig, debrid: { ...baseConfig.debrid, provider: null } };

test('a execução guarda o resultado e os avisos para o painel', async () => {
  const { repo } = setup();
  const reports = [];
  const run = { torrents: 3, trackers: 4, answered: 2, seeded: 1, seedless: 2, slept: 0, woke: 0, removed: 0, reason: 'seeds-few-trackers' };
  const fakeCheck = async ({ privateSources, onStart, onTracker, onWarn }) => {
    assert.deepEqual(privateSources, ['amigos-share-club']);
    onStart({ trackers: 4, torrents: 3 });
    onTracker({ seeded: 1 });
    onWarn('a lista de trackers XIU2 falhou: HTTP 500');
    return run;
  };

  const outcome = await runSeedCheck({ repo, config, log, report: (progress) => reports.push(progress), check: fakeCheck });

  assert.deepEqual(outcome, { reason: 'seeds-few-trackers' });
  const saved = repo.readState('seedCheck');
  assert.equal(saved.answered, 2);
  assert.deepEqual(saved.warnings, ['a lista de trackers XIU2 falhou: HTTP 500']);
  assert.deepEqual(reports.at(-1).seeds, { state: 'failed', total: 4, done: 1, torrents: 3, seeded: 1, reason: 'seeds-few-trackers' });
});

function weeklySetup({ enabled = true, last = null, running = null } = {}) {
  let tick;
  let time = START * 1000;
  const started = [];
  const weekly = createWeeklySeedCheck({
    store: { config: () => ({ seeds: { checkWeekly: enabled } }) },
    repo: { readState: () => last },
    runner: { status: () => ({ running }), start: (job) => started.push(job) },
    log,
    timers: { setInterval: (fn) => ((tick = fn), {}), clearInterval() {} },
    now: () => time,
  });
  return { weekly, started, tick: () => tick(), advance: (hours) => (time += hours * 3600_000) };
}

const finished = (reason = null) => ({ finishedAt: new Date(START * 1000).toISOString(), reason });

test('semanal: espera 7 dias depois de uma válida e 6 horas depois de uma que falhou', () => {
  const good = weeklySetup({ last: finished() });
  good.advance(7 * 24 - 1);
  good.tick();
  assert.deepEqual(good.started, []);
  good.advance(1);
  good.tick();
  good.tick();
  assert.deepEqual(good.started, ['seeds']);

  const bad = weeklySetup({ last: finished('seeds-few-trackers') });
  bad.advance(6);
  bad.tick();
  assert.deepEqual(bad.started, ['seeds']);
});

test('semanal: desligada ou com outro job rodando não dispara', () => {
  const off = weeklySetup({ enabled: false });
  off.tick();
  assert.deepEqual(off.started, []);
  assert.equal(off.weekly.status().nextRunAt, null);

  const busy = weeklySetup({ running: { job: 'sync' } });
  busy.tick();
  assert.deepEqual(busy.started, []);
});

test('a atualização agendada espera a verificação de seeds em vez de ser pulada', async () => {
  let running = { job: 'seeds' };
  const started = [];
  const pending = [];
  let time = new Date(2026, 8, 16, 10, 0);
  const runner = {
    status: () => ({ running }),
    idle: async () => (running = null),
    start: (job) => started.push(job),
  };
  const scheduler = createScheduler({
    store: { config: () => ({ schedule: { enabled: true, mode: 'interval', everyMinutes: 1 } }), onChange: () => () => {} },
    runner,
    log,
    timers: { setTimeout: (fn) => (pending.push(fn), {}), clearTimeout() {} },
    now: () => time,
  });

  time = new Date(2026, 8, 16, 10, 2);
  pending.shift()();
  await new Promise(setImmediate);
  scheduler.stop();

  assert.deepEqual(started, ['sync']);
});

test('painel liga a verificação e recebe a situação dos seeds', async () => {
  const { repo } = setup();
  const app = await buildAuthedServer(repo);

  const saved = await app.inject({ method: 'PUT', url: '/api/admin/settings', payload: { seeds: { checkWeekly: true } } });
  const { stats } = (await app.inject('/api/admin/status')).json();
  await app.close();

  assert.deepEqual(saved.json().seeds, { checkWeekly: true });
  assert.equal(stats.seeds.sleeping, 0);
  assert.equal(stats.seeds.last, null);
  assert.ok(stats.seeds.nextRunAt);
});
