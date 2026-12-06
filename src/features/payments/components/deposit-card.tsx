import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BanknoteIcon, CircleCheckIcon } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { KeyValueList, KeyValueRow } from '@/components/shared/key-value-list'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { activityKeys } from '@/features/activities/hooks'
import type { Lead } from '@/features/leads/api'
import { leadKeys } from '@/features/leads/hooks'
import {
  cancelPaymentDraft,
  createPaymentDraft,
  listPaymentRequests,
  PaymentsApiError,
  sendPaymentRequest,
  type PaymentRequest,
} from '@/features/payments/api'
import { paymentKeys, usePaymentsConfig } from '@/features/payments/hooks'
import {
  canReceivePush,
  depositFormSchema,
  effectiveStatus,
  PAYMENT_METHODS,
  UNAVAILABLE_TEXT,
  type DepositFormValues,
} from '@/features/payments/rules'
import { toUserMessage } from '@/lib/errors'
import { formatCurrency, formatDateTime, parseMoney } from '@/lib/format'

/** Cada cuánto se vuelve a consultar mientras se espera el pago. */
const WAITING_REFETCH_MS = 3000

function errorText(error: unknown): string {
  return error instanceof PaymentsApiError ? error.message : toUserMessage(error)
}

/**
 * "Anticipo" en la ficha de la oportunidad: preparar → confirmar → esperando pago → pagado o vencido.
 * El estado siempre viene de la base. "Pagado" solo aparece cuando el banco le confirmó el pago al Worker; si el
 * cobro no está configurado, lo dice en lugar de mostrar un botón que no hace nada.
 */
export function DepositCard({ lead }: { lead: Lead }) {
  const organizationId = lead.organization_id
  const queryClient = useQueryClient()
  const [preparing, setPreparing] = useState(false)
  const key = paymentKeys.lead(organizationId, lead.id)

  const config = usePaymentsConfig(organizationId)
  const requests = useQuery({
    queryKey: key,
    queryFn: () => listPaymentRequests(organizationId, lead.id),
    refetchInterval: (query) => {
      const latest = query.state.data?.[0]
      return latest && (latest.status === 'sending' || latest.status === 'pending')
        ? WAITING_REFETCH_MS
        : false
    },
  })

  // "Ahora" es el momento de la última consulta: así el render no depende del reloj y se actualiza con cada sondeo.
  const now = requests.dataUpdatedAt
  const paid = requests.data?.find((item) => item.status === 'paid' && item.kind === 'deposit')
  const balancePaid = requests.data?.find(
    (item) => item.status === 'paid' && item.kind === 'balance',
  )
  const latest = requests.data?.[0]
  const status = latest ? effectiveStatus(latest, now) : null

  // Cuando entra el pago, la oportunidad cambió de etapa y hay una actividad nueva en el historial.
  const paidId = paid?.id
  useEffect(() => {
    if (!paidId) return
    void queryClient.invalidateQueries({ queryKey: leadKeys.all(organizationId) })
    void queryClient.invalidateQueries({ queryKey: activityKeys.all(organizationId) })
  }, [paidId, organizationId, queryClient])

  const refresh = () => queryClient.invalidateQueries({ queryKey: key })
  const send = useMutation({
    mutationFn: (id: string) => sendPaymentRequest(organizationId, id),
    onSuccess: () => toast.success('Enviamos la solicitud de cobro.'),
    onError: (error) => toast.error(errorText(error)),
    onSettled: refresh,
  })
  const cancel = useMutation({
    mutationFn: (id: string) => cancelPaymentDraft(organizationId, id),
    onSuccess: () => toast.success('Cancelamos el cobro. No se envió nada.'),
    onError: (error) => toast.error(errorText(error)),
    onSettled: refresh,
  })

  let content
  if (requests.isPending || config.isPending) {
    content = <Skeleton className="h-20 w-full" aria-label="Cargando anticipo" />
  } else if (requests.isError) {
    content = <p className="text-sm text-destructive">{toUserMessage(requests.error)}</p>
  } else if (paid) {
    content = (
      <div role="status" className="space-y-1">
        <p className="flex items-center gap-2 font-medium">
          <CircleCheckIcon className="size-5 text-emerald-600" aria-hidden="true" />
          Anticipo pagado
        </p>
        <p className="numeric text-lg font-semibold">{formatCurrency(paid.amount)}</p>
        <p className="text-sm text-muted-foreground">
          Confirmado por el banco el {formatDateTime(paid.paid_at ?? paid.created_at)}. El dinero
          llegó directo a la cuenta del negocio.
        </p>
        {balancePaid && (
          <p className="text-sm font-medium" data-testid="deposit-balance-paid">
            Saldo pagado: <span className="numeric">{formatCurrency(balancePaid.amount)}</span>. El
            trabajo quedó pagado completo.
          </p>
        )}
      </div>
    )
  } else if (latest && status === 'draft') {
    content = (
      <div className="space-y-4">
        <p className="text-sm">Revisa el cobro antes de enviarlo. Todavía no se ha mandado nada.</p>
        <KeyValueList>
          <KeyValueRow label="Monto">{formatCurrency(latest.amount)}</KeyValueRow>
          <KeyValueRow label="Forma de cobro">{PAYMENT_METHODS[latest.method]}</KeyValueRow>
          <KeyValueRow label="Cliente">
            {lead.contact_name ?? 'Contacto de la oportunidad'}
          </KeyValueRow>
        </KeyValueList>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={send.isPending || cancel.isPending}
            aria-busy={send.isPending}
            onClick={() => send.mutate(latest.id)}
          >
            {send.isPending && <Spinner aria-hidden="true" />}
            {send.isPending ? 'Enviando…' : 'Confirmar y enviar'}
          </Button>
          <Button
            variant="outline"
            disabled={send.isPending || cancel.isPending}
            onClick={() => cancel.mutate(latest.id)}
          >
            Cancelar cobro
          </Button>
        </div>
      </div>
    )
  } else if (latest && (status === 'sending' || status === 'pending')) {
    content = <Waiting request={latest} contactName={lead.contact_name} />
  } else if (preparing && config.data?.available) {
    content = (
      <PrepareForm
        lead={lead}
        maxAmount={config.data.maxAmount}
        onCancel={() => setPreparing(false)}
        onPrepared={() => {
          setPreparing(false)
          void refresh()
        }}
      />
    )
  } else {
    const unavailable = config.isError
      ? 'No pudimos consultar si el cobro con CoDi está disponible. Recarga la página para intentar de nuevo.'
      : config.data && !config.data.available
        ? UNAVAILABLE_TEXT[config.data.reason ?? 'not_configured']
        : null
    content = (
      <div className="space-y-3">
        {status === 'expired' && (
          <p role="status" className="text-sm font-medium">
            El último cobro venció sin pagarse. No se cobró nada.
          </p>
        )}
        {status === 'failed' && (
          <p role="status" className="text-sm font-medium">
            El banco no aceptó la última solicitud de cobro. No se cobró nada.
          </p>
        )}
        {unavailable ? (
          <p className="text-sm text-muted-foreground">{unavailable}</p>
        ) : lead.status !== 'open' ? (
          <p className="text-sm text-muted-foreground">
            El anticipo se cobra mientras la oportunidad está abierta.
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Tu cliente paga con CoDi desde la app de su banco y el dinero llega directo a la
              cuenta del negocio. Al confirmarse el pago, la oportunidad pasa a «Autorizado».
            </p>
            <Button onClick={() => setPreparing(true)}>
              <BanknoteIcon aria-hidden="true" />
              {status === 'expired' || status === 'failed' ? 'Cobrar de nuevo' : 'Cobrar anticipo'}
            </Button>
          </>
        )}
      </div>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          <h2>Anticipo</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  )
}

function Waiting({
  request,
  contactName,
}: {
  request: PaymentRequest
  contactName: string | null
}) {
  return (
    <div role="status" className="space-y-3">
      <p className="flex items-center gap-2 font-medium">
        <Spinner aria-hidden="true" />
        Esperando el pago de {formatCurrency(request.amount)}
      </p>
      {request.method === 'qr' && request.qr_image && (
        <img
          src={`data:image/png;base64,${request.qr_image}`}
          alt="Código QR de CoDi para pagar el anticipo"
          className="size-56 rounded-md border bg-white p-2"
        />
      )}
      <p className="text-sm text-muted-foreground">
        {request.status === 'sending'
          ? 'Estamos enviando la solicitud al banco.'
          : request.method === 'push'
            ? `Enviamos la solicitud al celular de ${contactName ?? 'tu cliente'}. Debe aceptarla en la app de su banco.`
            : request.qr_image
              ? 'Pide a tu cliente que escanee el código con la app de su banco.'
              : 'El banco creó el cobro, pero no pudo generar la imagen del código. Espera a que venza y cobra con solicitud al celular.'}
      </p>
      <p className="text-sm text-muted-foreground">
        Vence el {formatDateTime(request.expires_at)}. Esta sección se actualiza sola cuando el
        banco confirme el pago.
      </p>
    </div>
  )
}

function PrepareForm({
  lead,
  maxAmount,
  onCancel,
  onPrepared,
}: {
  lead: Lead
  maxAmount: number
  onCancel: () => void
  onPrepared: () => void
}) {
  const legendId = useId()
  const pushAvailable = canReceivePush(lead.contact_phone)
  const schema = useMemo(
    () => depositFormSchema({ leadValue: lead.value, maxAmount }),
    [lead.value, maxAmount],
  )
  const form = useForm<DepositFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { amount: '', method: pushAvailable ? 'push' : 'qr' },
  })
  const prepare = useMutation({
    mutationFn: (values: DepositFormValues) =>
      createPaymentDraft(
        lead.organization_id,
        lead.id,
        values.method,
        parseMoney(values.amount) ?? 0,
      ),
    onSuccess: onPrepared,
    onError: (error) => toast.error(errorText(error)),
  })

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => void form.handleSubmit((values) => prepare.mutate(values))(event)}
    >
      <TextField
        control={form.control}
        name="amount"
        label="Monto del anticipo"
        inputMode="decimal"
        autoComplete="off"
        description={`En pesos. Máximo por cobro: ${formatCurrency(Math.min(maxAmount, lead.value))}.`}
      />
      <fieldset className="space-y-2" aria-labelledby={legendId}>
        <legend id={legendId} className="text-sm font-medium">
          Forma de cobro
        </legend>
        {(Object.keys(PAYMENT_METHODS) as (keyof typeof PAYMENT_METHODS)[]).map((method) => (
          <label key={method} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              value={method}
              disabled={method === 'push' && !pushAvailable}
              className="size-4 accent-primary"
              {...form.register('method')}
            />
            {PAYMENT_METHODS[method]}
          </label>
        ))}
        {!pushAvailable && (
          <p className="text-xs text-muted-foreground">
            La solicitud al celular necesita que el contacto tenga un celular de México (10
            dígitos).
          </p>
        )}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <SubmitButton isLoading={prepare.isPending} loadingText="Preparando…">
          Preparar cobro
        </SubmitButton>
        <Button type="button" variant="outline" disabled={prepare.isPending} onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
