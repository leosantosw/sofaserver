import { describe, expect, it } from 'vitest'

import { quietDays } from '@/features/trackers/quiet-days'
import type { Source } from '@/lib/schemas'

const NOW = Date.UTC(2026, 11, 26)
const daysAgo = (days: number) => NOW / 1000 - days * 86400

const tracker = (quietAfterDays?: number): Source => ({
  name: 'comando1',
  site: 'https://comando1.com',
  access: 'public',
  enabled: true,
  mode: 'pages',
  content: 'both',
  rps: 1,
  pages: null,
  stopAfterQuietPages: null,
  quietAfterDays,
  terms: null,
  rules: { requireYear: true, dedupe: null },
})

describe('quietDays', () => {
  it('conta os dias quando o tracker passou do limite dele', () => {
    expect(quietDays(tracker(7), daysAgo(23), NOW)).toBe(23)
    expect(quietDays(tracker(7), daysAgo(7), NOW)).toBe(7)
  })

  it('fica quieto dentro do limite, sem torrents ou sem limite', () => {
    expect(quietDays(tracker(7), daysAgo(6.9), NOW)).toBeNull()
    expect(quietDays(tracker(30), daysAgo(23), NOW)).toBeNull()
    expect(quietDays(tracker(7), null, NOW)).toBeNull()
    expect(quietDays(tracker(), daysAgo(90), NOW)).toBeNull()
  })

  it('não cobra novidade de tracker desativado', () => {
    expect(quietDays({ ...tracker(7), paused: true }, daysAgo(23), NOW)).toBeNull()
  })
})
