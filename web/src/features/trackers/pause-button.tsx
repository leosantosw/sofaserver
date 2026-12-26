import { PowerIcon, PowerOffIcon } from 'lucide-react'
import { toast } from 'sonner'

import { Hint } from '@/components/app/hint'
import { Button } from '@/components/ui/button'
import { useSaveSettings } from '@/lib/queries'
import type { Source } from '@/lib/schemas'

export function PauseButton({ source }: { source: Source }) {
  const save = useSaveSettings()
  const { name, paused = false } = source

  const toggle = () =>
    save.mutate({ sources: { [name]: { paused: !paused } } }, { onSuccess: () => toast.success(paused ? `${name} ativado` : `${name} desativado`) })

  return (
    <Hint label={paused ? 'Volta a buscar neste tracker' : 'Para de buscar neste tracker, sem perder configurações, conta nem torrents'}>
      <Button type="button" variant="outline" disabled={save.isPending} onClick={toggle}>
        {paused ? <PowerIcon data-icon="inline-start" /> : <PowerOffIcon data-icon="inline-start" />}
        {paused ? 'Ativar' : 'Desativar'}
      </Button>
    </Hint>
  )
}
