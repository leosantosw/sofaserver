import { SproutIcon } from 'lucide-react'

import { Hint } from '@/components/app/hint'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useJobActions } from '@/features/jobs/use-job-actions'
import { lastCheckText, warningTitle } from '@/features/settings/seeds-text'
import { formatNumber, when } from '@/lib/format'
import { JOBS } from '@/lib/labels'
import { useLoaded } from '@/lib/queries'

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums">{formatNumber(value)}</dd>
    </div>
  )
}

export function SeedsOverview() {
  const { status } = useLoaded()
  const actions = useJobActions()
  const { seedless, sleeping, removed, last, nextRunAt } = status.stats.seeds
  const blocked = status.job.running ? 'Espere o job atual terminar' : null
  const problem = last && warningTitle(last)

  return (
    <div className="space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Última verificação</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{last ? lastCheckText(last) : 'Nenhuma ainda.'}</p>
        </div>
        <Hint label={blocked ?? JOBS.seeds.hint}>
          <Button type="button" variant="outline" disabled={Boolean(blocked) || actions.starting} onClick={actions.seeds}>
            <SproutIcon data-icon="inline-start" />
            {JOBS.seeds.action}
          </Button>
        </Hint>
      </div>
      <dl className="grid grid-cols-3 gap-3">
        <Total label="Sem seed" value={seedless} />
        <Total label="Adormecidos" value={sleeping} />
        <Total label="Apagados" value={removed} />
      </dl>
      {problem && (
        <Alert variant="warning">
          <AlertTitle>{problem}</AlertTitle>
          {last.warnings.length > 0 && (
            <AlertDescription>
              {last.warnings.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </AlertDescription>
          )}
        </Alert>
      )}
      {nextRunAt && <p className="text-xs text-muted-foreground">Próxima: {when(nextRunAt)}.</p>}
    </div>
  )
}
