import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import { PauseButton } from '@/features/trackers/pause-button'
import { api } from '@/lib/api'
import type { Settings, Source } from '@/lib/schemas'

const tracker = (paused: boolean): Source => ({
  name: 'comando1',
  site: 'https://comando1.com',
  access: 'public',
  enabled: true,
  paused,
  mode: 'pages',
  content: 'both',
  rps: 1,
  pages: null,
  stopAfterQuietPages: null,
  terms: null,
  rules: { requireYear: true, dedupe: null },
})

const show = (paused: boolean) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <PauseButton source={tracker(paused)} />
      </TooltipProvider>
    </QueryClientProvider>
  )

describe('PauseButton', () => {
  const save = vi.spyOn(api, 'saveSettings')

  beforeEach(() => {
    save.mockReset().mockResolvedValue({} as Settings)
  })

  it('pausa mandando só o campo que muda', async () => {
    show(false)
    await userEvent.click(screen.getByRole('button', { name: 'Pausar comando1' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ sources: { comando1: { paused: true } } }))
  })

  it('oferece retomar quando está pausado', async () => {
    show(true)
    await userEvent.click(screen.getByRole('button', { name: 'Retomar comando1' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith({ sources: { comando1: { paused: false } } }))
  })
})
