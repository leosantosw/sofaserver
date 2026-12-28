'use strict';

const dgram = require('node:dgram');
const { randomBytes } = require('node:crypto');
const { resolvePublic } = require('./publicAddress');

const PROTOCOL_ID = Buffer.from('0000041727101980', 'hex');
const ACTION = { connect: 0, scrape: 2 };
const CONNECTION_TTL_MS = 50000;
const TIMEOUT_MS = 2500;
const ATTEMPTS = 3;
const BATCH_SIZE = 70;
const HEADER_BYTES = 8;
const ENTRY_BYTES = 12;

const uint32 = (value) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
};

async function openUdpTracker(url) {
  const { hostname, port } = new URL(url);
  const address = await resolvePublic(hostname);
  const socket = dgram.createSocket('udp4');
  const waiting = new Map();
  let connection = null;

  socket.on('error', () => settleAll());
  socket.on('message', (message) => {
    if (message.length < HEADER_BYTES) return;
    waiting.get(message.readUInt32BE(4))?.(message);
  });

  function settleAll() {
    for (const settle of [...waiting.values()]) settle(null);
  }

  function ask(head, action, body = Buffer.alloc(0)) {
    return new Promise((resolve) => {
      const transaction = randomBytes(4);
      const id = transaction.readUInt32BE();
      const timer = setTimeout(() => settle(null), TIMEOUT_MS);
      const settle = (message) => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(message?.readUInt32BE(0) === action ? message : null);
      };
      waiting.set(id, settle);
      socket.send(Buffer.concat([head, uint32(action), transaction, body]), Number(port) || 80, address, (err) => err && settle(null));
    });
  }

  async function connect() {
    if (connection && Date.now() < connection.expiresAt) return connection.id;
    const message = await ask(PROTOCOL_ID, ACTION.connect);
    if (!message || message.length < 16) return null;
    connection = { id: Buffer.from(message.subarray(8, 16)), expiresAt: Date.now() + CONNECTION_TTL_MS };
    return connection.id;
  }

  const readSeeders = (message, hashes) =>
    new Map(
      hashes
        .map((hash, index) => [hash, HEADER_BYTES + index * ENTRY_BYTES])
        .filter(([, offset]) => offset + ENTRY_BYTES <= message.length)
        .map(([hash, offset]) => [hash, message.readUInt32BE(offset)])
    );

  async function scrape(hashes) {
    const body = Buffer.from(hashes.join(''), 'hex');
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const id = await connect();
      const message = id && (await ask(id, ACTION.scrape, body));
      if (message) return readSeeders(message, hashes);
      connection = null;
    }
    throw new Error('sem resposta');
  }

  function close() {
    settleAll();
    socket.close();
  }

  return { batchSize: BATCH_SIZE, scrape, close };
}

module.exports = { openUdpTracker };
