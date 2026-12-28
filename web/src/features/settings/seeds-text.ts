import { ago, formatNumber, plural } from '@/lib/format'
import { REASONS } from '@/lib/labels'
import type { SeedCheck } from '@/lib/schemas'

export function lastCheckText(last: SeedCheck, now = Date.now()) {
  return [
    ago(last.finishedAt, now),
    last.trackers > 0 && `${formatNumber(last.answered)} de ${plural(last.trackers, 'tracker respondeu', 'trackers responderam')}`,
    last.torrents > 0 && `${formatNumber(last.seedless)} de ${plural(last.torrents, 'torrent', 'torrents')} sem seed`,
    last.slept > 0 && plural(last.slept, 'adormeceu', 'adormeceram'),
    last.woke > 0 && plural(last.woke, 'acordou', 'acordaram'),
    last.removed > 0 && plural(last.removed, 'apagado', 'apagados'),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function warningTitle(last: SeedCheck) {
  if (last.reason) return REASONS[last.reason]?.text ?? 'A verificação de seeds não contou.'
  return last.warnings.length > 0 ? 'A verificação contou, mas com avisos.' : null
}
