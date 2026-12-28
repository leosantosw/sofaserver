'use strict';

const LISTS = [
  { name: 'ngosang', url: 'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_all.txt' },
  { name: 'XIU2', url: 'https://raw.githubusercontent.com/XIU2/TrackersListCollection/master/all.txt' },
  { name: 'newTrackon', url: 'https://newtrackon.com/api/stable' },
];

const MAX_PER_LIST = 500;
const PROTOCOLS = new Set(['udp:', 'http:', 'https:']);

function isTrackerUrl(text) {
  if (!URL.canParse(text)) return false;
  const { protocol, hostname } = new URL(text);
  return PROTOCOLS.has(protocol) && Boolean(hostname);
}

const parseList = (text) => [...new Set(text.split(/\s+/).filter(isTrackerUrl))].slice(0, MAX_PER_LIST);

async function downloadList({ url }, getText) {
  const trackers = parseList(await getText(url));
  if (!trackers.length) throw new Error('a lista veio vazia');
  return trackers;
}

async function loadTrackers({ getText, saved = {}, onWarn = () => {}, signal }) {
  const lists = {};

  await Promise.all(
    LISTS.map(async (list) => {
      try {
        lists[list.name] = await downloadList(list, getText);
      } catch (err) {
        if (signal?.aborted) throw err;
        const previous = saved[list.name];
        if (previous) lists[list.name] = previous;
        onWarn(`a lista de trackers ${list.name} falhou: ${err.message}${previous ? ' · usando a última que funcionou' : ''}`);
      }
    })
  );

  return { lists, trackers: [...new Set(Object.values(lists).flat())] };
}

module.exports = { loadTrackers, LISTS };
