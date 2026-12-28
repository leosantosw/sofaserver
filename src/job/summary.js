'use strict';

const { formatDuration } = require('../lib/duration');

const JOB_LABEL = { sync: 'Atualização do catálogo', enrich: 'Busca de capas e notas', cache: 'Verificação de cache', seeds: 'Verificação de seeds' };

const REASON_TEXT = {
  'no-tmdb-key': 'sem TMDB_API_KEY: capas e notas não foram buscadas',
  'tmdb-failed': 'a TMDB falhou: capas e notas ficam para a próxima',
  'no-debrid': 'sem debrid configurado: o cache não foi verificado',
  'no-cache-lookup': 'o debrid escolhido não tem consulta de cache',
  'cache-failed': 'a verificação de cache falhou: esta verificação não contou',
  'seeds-no-lists': 'nenhuma lista de trackers disponível: esta verificação não contou',
  'seeds-few-trackers': 'poucos trackers responderam: esta verificação não contou',
  'seeds-sudden-loss': 'torrents demais perderam os seeds de uma vez: esta verificação não contou',
};

const percentOf = (part, whole) => `${Math.round((part / whole) * 100)}%`;

const count = (n) => n.toLocaleString('pt-BR');
const plural = (n, one, many) => `${count(n)} ${n === 1 ? one : many}`;
const joined = (parts) => parts.filter(Boolean).join(' · ');
const countRemoved = (removed) => Object.values(removed).reduce((sum, n) => sum + n, 0);

function stopText({ stop, stopAfter, pages }) {
  if (stop === 'quiet') return `parou após ${plural(stopAfter, 'página', 'páginas')} sem novidade`;
  if (stop === 'cap') return `limite de ${plural(pages, 'página', 'páginas')} atingido`;
  if (stop === 'loop') return 'o site repetiu uma página';
  if (stop === 'error') return 'parou num erro';
  return null;
}

function describeSourceRun(run, ms) {
  const removed = countRemoved(run.removed);
  return joined([
    run.terms && (run.byCategory ? plural(run.terms, 'categoria', 'categorias') : plural(run.terms, 'termo', 'termos')),
    plural(run.pages, 'página', 'páginas'),
    run.inserted ? `+${count(run.inserted)} ${run.inserted === 1 ? 'novo' : 'novos'}` : 'nenhum novo',
    removed && `${plural(removed, 'removido', 'removidos')} pelas regras`,
    !run.terms && stopText(run),
    formatDuration(ms),
  ]);
}

function describeTmdbRun(total, ms) {
  return joined([
    plural(total.seen, 'obra consultada', 'obras consultadas'),
    `${count(total.ok)} ${total.ok === 1 ? 'casada' : 'casadas'}`,
    total.ambiguous && plural(total.ambiguous, 'ambígua', 'ambíguas'),
    total.notFound && `${count(total.notFound)} sem match`,
    total.skipped && plural(total.skipped, 'ignorada', 'ignoradas'),
    total.failed && `${count(total.failed)} com erro`,
    formatDuration(ms),
  ]);
}

function describeCacheRun(total, ms) {
  return joined([
    plural(total.checked, 'torrent verificado', 'torrents verificados'),
    `${count(total.cached)} no cache (${percentOf(total.cached, total.checked)})`,
    formatDuration(ms),
  ]);
}

function describeSeedRun(run, ms) {
  return joined([
    plural(run.torrents, 'torrent verificado', 'torrents verificados'),
    `${count(run.answered)} de ${plural(run.trackers, 'tracker respondeu', 'trackers responderam')}`,
    `${count(run.seedless)} sem seed`,
    run.slept && plural(run.slept, 'adormeceu', 'adormeceram'),
    run.woke && plural(run.woke, 'acordou', 'acordaram'),
    run.removed && plural(run.removed, 'apagado', 'apagados'),
    formatDuration(ms),
  ]);
}

function describeStart(job, { sources } = {}) {
  return joined([`${JOB_LABEL[job]} iniciada`, sources?.length && `só ${sources.join(', ')}`]);
}

function outcomeFacts(progress) {
  if (!progress) return [];
  const inserted = progress.sources.reduce((sum, source) => sum + source.inserted, 0);
  const { tmdb } = progress;
  return [
    progress.sources.length > 0 && (inserted ? `+${plural(inserted, 'torrent novo', 'torrents novos')}` : 'nenhum torrent novo'),
    tmdb?.state === 'done' && tmdb.ok > 0 && plural(tmdb.ok, 'obra casada', 'obras casadas'),
    progress.cache?.state === 'done' && progress.cache.done > 0 && `${count(progress.cache.cached)} de ${count(progress.cache.done)} no cache`,
    progress.seeds?.state === 'done' && progress.seeds.torrents > 0 && `${count(progress.seeds.seeded)} de ${count(progress.seeds.torrents)} com seed`,
  ];
}

function describeOutcome({ job, result, reason, error, startedAt, finishedAt, progress }) {
  const label = JOB_LABEL[job];
  const took = formatDuration(new Date(finishedAt) - new Date(startedAt));

  if (result === 'failed') return { level: 'error', message: joined([`${label} falhou após ${took}`, error]) };
  if (result === 'cancelled') return { level: 'warn', message: `${label} cancelada após ${took}` };
  if (result === 'skipped') return { level: 'warn', message: joined([`${label} pulada`, REASON_TEXT[reason]]) };
  return {
    level: reason ? 'warn' : 'info',
    message: joined([`${label} concluída em ${took}`, ...outcomeFacts(progress), REASON_TEXT[reason]]),
  };
}

module.exports = { describeSourceRun, describeTmdbRun, describeCacheRun, describeSeedRun, describeStart, describeOutcome, countRemoved };
