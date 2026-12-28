import { Controller, useFormContext } from 'react-hook-form'

import { FormSection } from '@/components/app/form-section'
import { SwitchField } from '@/components/app/switch-field'
import { SECTIONS } from '@/features/settings/sections'
import { SeedsOverview } from '@/features/settings/seeds-overview'
import type { SettingsForm } from '@/features/settings/settings-form'

export function SeedsSection() {
  const { control } = useFormContext<SettingsForm>()

  return (
    <FormSection {...SECTIONS.seeds}>
      <Controller
        control={control}
        name="seeds.checkWeekly"
        render={({ field }) => (
          <SwitchField
            label="Verificar seeds toda semana"
            description="Após 4 semanas sem seed, o torrent adormece e some do app. Volta sozinho se ganhar seed; após 1 ano, é apagado."
            checked={field.value}
            onCheckedChange={field.onChange}
          />
        )}
      />
      <SeedsOverview />
    </FormSection>
  )
}
