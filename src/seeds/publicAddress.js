'use strict';

const dns = require('node:dns');
const { BlockList, isIP } = require('node:net');

const RESERVED = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
];

const blocked = new BlockList();
for (const [network, prefix] of RESERVED) blocked.addSubnet(network, prefix);

const isPublicAddress = (address) => isIP(address) === 4 && !blocked.check(address);

async function resolvePublic(host) {
  const address = isIP(host) ? host : (await dns.promises.lookup(host, { family: 4 })).address;
  if (!isPublicAddress(address)) throw new Error(`endereço não público: ${host}`);
  return address;
}

module.exports = { resolvePublic, isPublicAddress };
