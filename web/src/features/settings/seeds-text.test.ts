import { describe, expect, it } from 'vitest'

import { lastCheckText, warningTitle } from '@/features/settings/seeds-text'
import type { SeedCheck } from '@/lib/schemas'

const FINISHED = '2026-12-28T12:00:00.000Z'

const seedCheck = (over: Partial<SeedCheck> = {}): SeedCheck => ({
  finishedAt: FINISHED,
  reason: null,
  torrents: 2588,
  trackers: 142,
  answered: 94,
  seedless: 1160,
  slept: 0,
  woke: 0,
  removed: 0,
  warnings: [],
  ...over,
})

describe('última verificação de seeds', () => {
  it('resume só o que aconteceu', () => {
    const text = lastCheckText(seedCheck({ slept: 1, woke: 3 }), Date.parse(FINISHED))

    expect(text).toContain('94 de 142 trackers responderam · 1.160 de 2.588 torrents sem seed · 1 adormeceu · 3 acordaram')
    expect(text).not.toContain('apagado')
  })

  it('avisa quando a verificação não contou ou teve problemas', () => {
    expect(warningTitle(seedCheck())).toBeNull()
    expect(warningTitle(seedCheck({ reason: 'seeds-few-trackers' }))).toBe('Poucos trackers responderam: a verificação de seeds não contou.')
    expect(warningTitle(seedCheck({ warnings: ['a lista falhou'] }))).toBe('A verificação contou, mas com avisos.')
  })
})
