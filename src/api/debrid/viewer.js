'use strict';

const { BlockList, isIPv4 } = require('node:net');

const NOT_PUBLIC = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
]) {
  NOT_PUBLIC.addSubnet(network, prefix);
}

function viewerIpOf(request) {
  const ip = String(request.headers['cf-connecting-ip'] ?? request.ip ?? '').replace(/^::ffff:/i, '');
  return isIPv4(ip) && !NOT_PUBLIC.check(ip) ? ip : null;
}

module.exports = { viewerIpOf };
