'use strict';

const { DebridError } = require('../errors');
const { magnetOf } = require('../../lib/infohash');
const { createTorboxApi } = require('./api');
const { pickSubtitles } = require('../subtitles');
const { videosOf, pathsOf, pickVideo, toFile, listed, isReady, hasFailed, progressOf } = require('./files');
const recentlyAdded = require('./recent');

// A cached torrent becomes ready within a second of being added; wait that
// long before answering "downloading", so the TV gets the link on the first call.
const CACHED_READY_TRIES = 5;
const CACHED_READY_WAIT_MS = 700;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const notInDebrid = () => new DebridError('torrent nao esta no TorBox', 404, 'not_found');

function refusedAsMissing(err) {
  if (err.code === 'provider_error') return null;
  throw err;
}

function create({ token, viewerIp, timeoutMs, fetch, wait = sleep, recent = recentlyAdded.shared }) {
  const api = createTorboxApi({ token, viewerIp, timeoutMs, fetch });

  async function findKnown(hash) {
    const id = recent.idOf(hash);
    if (id === null) return null;
    const torrent = await api.getTorrent(id).catch(refusedAsMissing);
    if (String(torrent?.hash).toLowerCase() === hash) return torrent;
    recent.forget(hash);
    return null;
  }

  async function findTorrent(hash) {
    const known = await findKnown(hash);
    if (known) return known;

    const listed = await api.findByHash(hash);
    if (!listed) return null;
    recent.remember(hash, listed.id);
    return isReady(listed) ? listed : ((await findKnown(hash)) ?? listed);
  }

  async function linkSubtitles(torrent, video, pack) {
    const picked = pickSubtitles(pathsOf(torrent.files), video, { pack });
    const links = await Promise.allSettled(picked.map(({ id }) => api.requestLink(torrent.id, id)));
    return picked.map((subtitle, index) => ({ ...subtitle, url: links[index].value })).filter(({ url }) => url);
  }

  async function describe(torrent, want) {
    if (hasFailed(torrent)) return { status: 'failed', reason: 'provider_failed', state: torrent.download_state };
    if (!isReady(torrent)) return progressOf(torrent);

    const videos = videosOf(torrent.files);
    if (!videos.length) return { status: 'failed', reason: 'no_video' };

    const files = videos.length > 1 ? { files: listed(videos) } : {};
    const chosen = pickVideo(videos, want);
    if (!chosen) return { status: 'failed', reason: 'episode_not_found', ...files };

    const [url, subtitles] = await Promise.all([
      api.requestLink(torrent.id, chosen.id),
      linkSubtitles(torrent, chosen, videos.length > 1),
    ]);
    return { status: 'ready', url, file: toFile(chosen), subtitles, ...files };
  }

  async function waitUntilReady(torrentId) {
    let torrent = null;
    for (let attempt = 0; attempt < CACHED_READY_TRIES; attempt++) {
      torrent = await api.getTorrent(torrentId);
      if (torrent && isReady(torrent)) break;
      await wait(CACHED_READY_WAIT_MS);
    }
    return torrent;
  }

  return {
    /**
     * Idempotent: a torrent already in the account is only described. A new
     * one is added -- instantly ready when TorBox has it cached.
     */
    async resolve(hash, want = {}, { torrentFile = null } = {}) {
      const existing = await findTorrent(hash);
      if (existing) return describe(existing, want);

      const cached = (await api.cachedHashes([hash])).has(hash);
      const created =
        cached || !torrentFile ? await api.createTorrent(magnetOf(hash)) : await api.createTorrentFromFile(await torrentFile(), hash);

      // All download slots busy: TorBox queues it and there is no torrent id yet.
      if (created?.torrent_id === undefined) return { status: 'queued', cached };
      recent.remember(hash, created.torrent_id);

      const torrent = cached ? await waitUntilReady(created.torrent_id) : await api.getTorrent(created.torrent_id);
      if (!torrent) return { ...progressOf({}), cached };
      return { ...(await describe(torrent, want)), cached };
    },

    /** Cache status of many hashes at once. Read only: adds nothing to the account. */
    async checkCached(hashes) {
      const cached = await api.cachedHashes(hashes);
      return Object.fromEntries(hashes.map((hash) => [hash, cached.has(hash)]));
    },

    /** Read only: never adds anything, so the TV can poll it freely. */
    async status(hash, want = {}) {
      const torrent = await findTorrent(hash);
      if (!torrent) throw notInDebrid();
      return describe(torrent, want);
    },

    async remove(hash) {
      const torrent = await findTorrent(hash);
      if (!torrent) throw notInDebrid();
      await api.control(torrent.id, 'delete');
      recent.forget(hash);
      return { removed: true };
    },
  };
}

module.exports = {
  id: 'torbox',
  label: 'TorBox',
  secret: 'torboxToken',
  cacheBatch: 1000,
  create,
};
