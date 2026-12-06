import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CopyIcon, LinkIcon, MessageCircleIcon } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import type { Lead } from '@/features/leads/api'
import { listPaymentRequests } from '@/features/payments/api'
import { paymentKeys, usePaymentsConfig } from '@/features/payments/hooks'
import { cancelQuoteLink, createQuoteLink, getOpenQuoteLink } from '@/features/quotes/api'
import {
  isLinkExpired,
  quoteLinkSchema,
  quoteMessage,
  quoteUrl,
  type QuoteLinkFormValues,
} from '@/features/quotes/rules'
import { buildWhatsAppLink } from '@/features/whatsapp/link'
import { toUserMessage } from '@/lib/errors'
import { formatCurrency, formatDateTime, parseMoney } from '@/lib/format'

/**
 * "Liga para tu cliente" en la ficha de la oportunidad: genera la liga pública de la cotización con el anticipo a
 * cobrar. El token solo existe al generarla (la base guarda su huella): la liga se muestra una vez para copiarla o
 * mandarla por WhatsApp; si se pierde, se genera otra (cancela la anterior).
 */
export function QuoteLinkCard({ lead, businessName }: { lead: Lead; businessName: string }) {
  const organizationId = lead.organization_id
  const queryClient = useQueryClient()
  const key = paymentKeys.quoteLink(organizationId, lead.id)
  const config = usePaymentsConfig(organizationId)
  const link = useQuery({ queryKey: key, queryFn: () => getOpenQuoteLink(organizationId, lead.id) })
  // Los mismos datos que la tarjeta «Anticipo» (misma llave de caché): ¿ya hay algún pago?
  const requests = useQuery({
    queryKey: paymentKeys.lead(organizationId, lead.id),
    queryFn: () => listPaymentRequests(organizationId, lead.id),
  })
  const hasPaid = requests.data?.some((item) => item.status === 'paid') ?? false
  const [created, setCreated] = useState<{ url: string; deposit: number } | null>(null)
  const [replacing, setReplacing] = useState(false)

  const cancel = useMutation({
    mutationFn: (id: string) => cancelQuoteLink(organizationId, id),
    onSuccess: () => {
      setCreated(null)
      toast.success('Cancelamos la liga. Quien la tenga ya no podrá abrirla.')
    },
    onError: (error) => toast.error(toUserMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  })

  const now = link.dataUpdatedAt
  // Con un pago, la liga sigue abierta aunque pasen los 7 días: el cliente paga el saldo con ella.
  const active = link.data && (hasPaid || !isLinkExpired(link.data, now)) ? link.data : null

  // Sin cobro con CoDi disponible no hay liga que compartir. La tarjeta «Anticipo» ya explica por qué.
  if (config.isError || (config.data && !config.data.available)) return null

  let content
  if (link.isPending || config.isPending) {
    content = <Skeleton className="h-20 w-full" aria-label="Cargando liga" />
  } else if (link.isError) {
    content = <p className="text-sm text-destructive">{toUserMessage(link.error)}</p>
  } else if (created) {
    content = (
      <CreatedLink
        url={created.url}
        message={quoteMessage({
          business: businessName,
          service: lead.title,
          deposit: created.deposit,
          url: created.url,
        })}
        phone={lead.contact_phone}
        onDone={() => setCreated(null)}
      />
    )
  } else if (active && !replacing) {
    content = (
      <div className="space-y-3">
        <p className="text-sm">
          Hay una liga activa para cobrar un anticipo de{' '}
          <span className="numeric font-medium">{formatCurrency(active.deposit_amount)}</span>.{' '}
          {hasPaid
            ? 'Ya hay un pago: sigue abierta para que tu cliente pague el saldo cuando termine el trabajo.'
            : `Vence el ${formatDateTime(active.expires_at)}.`}
        </p>
        <p className="text-xs text-muted-foreground">
          Por seguridad no volvemos a mostrar la liga. Si la perdiste, genera una nueva: la anterior
          deja de funcionar.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setReplacing(true)}>
            Generar una nueva liga
          </Button>
          <Button
            variant="outline"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate(active.id)}
          >
            Cancelar liga
          </Button>
        </div>
      </div>
    )
  } else {
    content = (
      <LinkForm
        lead={lead}
        maxAmount={config.data?.maxAmount ?? 0}
        onCancel={replacing ? () => setReplacing(false) : undefined}
        onCreated={(token, deposit) => {
          setReplacing(false)
          setCreated({ url: quoteUrl(window.location.origin, token), deposit })
          void queryClient.invalidateQueries({ queryKey: key })
        }}
      />
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          <h2>Liga para tu cliente</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  )
}

function LinkForm({
  lead,
  maxAmount,
  onCancel,
  onCreated,
}: {
  lead: Lead
  maxAmount: number
  onCancel?: () => void
  onCreated: (token: string, deposit: number) => void
}) {
  const schema = useMemo(
    () => quoteLinkSchema({ leadValue: lead.value, maxAmount }),
    [lead.value, maxAmount],
  )
  const form = useForm<QuoteLinkFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { deposit: '' },
  })
  const generate = useMutation({
    mutationFn: async (values: QuoteLinkFormValues) => {
      const deposit = parseMoney(values.deposit) ?? 0
      return { token: await createQuoteLink(lead.id, deposit), deposit }
    },
    onSuccess: ({ token, deposit }) => onCreated(token, deposit),
    onError: (error) => toast.error(toUserMessage(error)),
  })

  if (lead.status !== 'open') {
    return (
      <p className="text-sm text-muted-foreground">
        La liga se comparte mientras la oportunidad está abierta.
      </p>
    )
  }

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => void form.handleSubmit((values) => generate.mutate(values))(event)}
    >
      <p className="text-sm text-muted-foreground">
        Tu cliente abre la liga, ve el servicio y el total, y paga el anticipo con CoDi desde la app
        de su banco. La liga dura 7 días; si paga el anticipo, sigue abierta para que pague el
        saldo.
      </p>
      <TextField
        control={form.control}
        name="deposit"
        label="Anticipo a cobrar"
        inputMode="decimal"
        autoComplete="off"
        description={`En pesos. Máximo: ${formatCurrency(Math.min(maxAmount, lead.value))}.`}
      />
      <div className="flex flex-wrap gap-2">
        <SubmitButton isLoading={generate.isPending} loadingText="Generando…">
          <LinkIcon aria-hidden="true" />
          Generar liga
        </SubmitButton>
        {onCancel && (
          <Button type="button" variant="outline" disabled={generate.isPending} onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  )
}

function CreatedLink({
  url,
  message,
  phone,
  onDone,
}: {
  url: string
  message: string
  phone: string | null
  onDone: () => void
}) {
  const inputId = useId()
  const whatsapp = buildWhatsAppLink(phone, message)

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Copiamos la liga.')
    } catch {
      toast.error('No pudimos copiarla. Selecciona la liga y cópiala a mano.')
    }
  }

  return (
    <div className="space-y-3" role="status">
      <p className="text-sm font-medium">Liga lista. Cópiala o mándala ahora:</p>
      <div className="grid gap-1.5">
        <Label htmlFor={inputId}>Liga de la cotización</Label>
        <Input
          id={inputId}
          readOnly
          value={url}
          className="font-mono text-xs"
          onFocus={(event) => event.currentTarget.select()}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Por seguridad no la volvemos a mostrar. Si la pierdes, genera una nueva.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void copy()}>
          <CopyIcon aria-hidden="true" />
          Copiar liga
        </Button>
        {whatsapp && (
          <Button variant="outline" asChild>
            <a href={whatsapp} target="_blank" rel="noopener noreferrer">
              <MessageCircleIcon aria-hidden="true" />
              Enviar por WhatsApp
            </a>
          </Button>
        )}
        <Button variant="ghost" onClick={onDone}>
          Listo
        </Button>
      </div>
    </div>
  )
}
