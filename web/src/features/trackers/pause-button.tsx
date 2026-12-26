import { PauseIcon } from 'lucide-react'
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

  if (paused) {
    return (
      <Button variant="outline" size="sm" aria-label={`Retomar ${name}`} disabled={save.isPending} onClick={toggle}>
        Retomar
      </Button>
    )
  }
  return (
    <Hint label="Pausar: para de buscar neste tracker, sem perder configurações, conta nem torrents">
      <Button variant="ghost" size="icon" aria-label={`Pausar ${name}`} disabled={save.isPending} onClick={toggle}>
        <PauseIcon />
      </Button>
    </Hint>
  )
}
