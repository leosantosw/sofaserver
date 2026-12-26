import { PauseIcon, RotateCcwIcon } from 'lucide-react'
import { toast } from 'sonner'

import { Hint } from '@/components/app/hint'
import { Button } from '@/components/ui/button'
import { useSaveSettings } from '@/lib/queries'
import type { Source } from '@/lib/schemas'

export function PauseButton({ source }: { source: Source }) {
  const save = useSaveSettings()
  const { name, paused = false } = source

  const toggle = () =>
    save.mutate({ sources: { [name]: { paused: !paused } } }, { onSuccess: () => toast.success(paused ? `${name} retomado` : `${name} pausado`) })

  return (
    <Hint label={paused ? 'Volta a buscar neste tracker' : 'Para de buscar neste tracker, sem perder configurações, conta nem torrents'}>
      <Button type="button" variant="outline" disabled={save.isPending} onClick={toggle}>
        {paused ? <RotateCcwIcon data-icon="inline-start" /> : <PauseIcon data-icon="inline-start" />}
        {paused ? 'Retomar' : 'Pausar'}
      </Button>
    </Hint>
  )
}
