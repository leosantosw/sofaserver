import { Controller, useFormContext } from 'react-hook-form'
import { toast } from 'sonner'

import { confirmAction } from '@/components/app/confirm-store'
import { FormSection } from '@/components/app/form-section'
import { SecretField, type SecretMeta } from '@/components/app/secret-field'
import { accountSecret, ACCOUNT_FIELDS, type AccountField, type TrackerForm } from '@/features/trackers/tracker-form'
import { useSaveSettings } from '@/lib/queries'
import type { Settings, Source } from '@/lib/schemas'

const ACCOUNT_META: Record<AccountField, SecretMeta> = {
  apiKey: {
    label: 'Chave de API',
    hint: 'Gerada no site do tracker, em Configurações → Integrações. Fica no servidor, cifrada.',
    missing: { label: 'ausente — sem sincronizar', variant: 'warning' },
  },
}

const DESCRIPTION = {
  on: 'Tracker privado: sem a sua chave ele não lê nada.',
  off: 'Tracker privado: defina SECRETS_KEY no .env para guardar a chave.',
}

type AccountSectionProps = { source: Source; secrets: Settings['secrets'] }

export function AccountSection({ source, secrets }: AccountSectionProps) {
  const { control } = useFormContext<TrackerForm>()
  const save = useSaveSettings()

  async function onRemove(name: string) {
    const ok = await confirmAction({
      title: 'Remover do painel?',
      description: `Sem a chave, o ${source.name} para de sincronizar até você cadastrar outra.`,
      confirmLabel: 'Remover',
    })
    if (ok) save.mutate({ secrets: { [name]: null } }, { onSuccess: () => toast.success('Removido do painel') })
  }

  return (
    <FormSection id="conta" title="Conta" description={secrets.encryption ? DESCRIPTION.on : DESCRIPTION.off}>
      {ACCOUNT_FIELDS.map((field) => {
        const name = accountSecret(source.name, field)
        const status = secrets.statuses[name] ?? { source: null }
        return (
          <Controller
            key={`${field}:${status.source ?? 'none'}`}
            control={control}
            name={field}
            render={({ field: input, fieldState }) => (
              <div className="space-y-1.5">
                <SecretField
                  meta={ACCOUNT_META[field]}
                  status={status}
                  encryption={secrets.encryption}
                  value={input.value ?? ''}
                  onChange={input.onChange}
                  onRemove={() => onRemove(name)}
                />
                {fieldState.error && <p className="text-xs text-destructive">{fieldState.error.message}</p>}
              </div>
            )}
          />
        )
      })}
    </FormSection>
  )
}
