'use strict';

const { resolvePublic } = require('./publicAddress');
const { decodeBencode } = require('./bencode');

const CLIENTS = { 'http:': require('node:http'), 'https:': require('node:https') };
const TIMEOUT_MS = 8000;
const BATCH_SIZE = 30;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const ANNOUNCE = /\/announce([^/]*)$/;

const escapeHash = (hash) => hash.replace(/../g, '%$&');

function download(url, address) {
  return new Promise((resolve, reject) => {
    const lookup = (host, options, done) => (options.all ? done(null, [{ address, family: 4 }]) : done(null, address, 4));
    const request = CLIENTS[url.protocol].get(url, { lookup, signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'curl/8' } }, (response) => {
      const chunks = [];
      let size = 0;
      response.on('error', reject);
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) return request.destroy(new Error('resposta grande demais'));
        chunks.push(chunk);
      });
      response.on('end', () =>
        response.statusCode === 200 ? resolve(Buffer.concat(chunks)) : reject(new Error(`HTTP ${response.statusCode}`))
      );
    });
    request.on('error', reject);
  });
}

function readSeeders(body, hashes) {
  const answer = decodeBencode(body);
  const files = answer instanceof Map ? answer.get('files') : null;
  if (!(files instanceof Map)) throw new Error('o tracker recusou a consulta');

  return new Map(
    hashes
      .map((hash) => [hash, files.get(Buffer.from(hash, 'hex').toString('latin1'))])
      .filter(([, file]) => file instanceof Map)
      .map(([hash, file]) => [hash, Number(file.get('complete')) || 0])
  );
}

async function openHttpTracker(url) {
  if (!ANNOUNCE.test(url)) throw new Error('o tracker não aceita consulta de seeds');
  const scrapeUrl = url.replace(ANNOUNCE, '/scrape$1');
  const address = await resolvePublic(new URL(url).hostname);

  async function scrape(hashes) {
    const query = hashes.map((hash) => `info_hash=${escapeHash(hash)}`).join('&');
    return readSeeders(await download(new URL(`${scrapeUrl}?${query}`), address), hashes);
  }

  return { batchSize: BATCH_SIZE, scrape, close() {} };
}

module.exports = { openHttpTracker, readSeeders };
