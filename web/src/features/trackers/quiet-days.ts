import type { Source } from '@/lib/schemas'

const DAY_SECONDS = 86400

export function quietDays(source: Source, lastAddedAt: number | null | undefined, now = Date.now()) {
  if (source.paused || !source.quietAfterDays || !lastAddedAt) return null
  const days = Math.floor((now / 1000 - lastAddedAt) / DAY_SECONDS)
  return days >= source.quietAfterDays ? days : null
}
