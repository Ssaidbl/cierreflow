import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheckIcon, QrCodeIcon, SmartphoneIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { BrandMark } from '@/components/shared/brand'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import {
  getPublicQuote,
  PublicQuoteError,
  requestPublicCharge,
  type ChargeKind,
  type PublicQuote,
} from '@/features/quotes/api'
import { tokenFromHash } from '@/features/quotes/rules'
import { formatCurrency, formatDateTime } from '@/lib/format'

/** Cada cuánto se vuelve a consultar mientras se espera el pago. */
const WAITING_REFETCH_MS = 3000

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-muted/40 text-foreground">
      <main className="mx-auto max-w-lg space-y-6 px-4 py-8 sm:py-12">
        {children}
        <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <BrandMark className="size-4" />
          Cotización compartida con CierreFlow
        </p>
      </main>
    </div>
  )
}

/**
 * /cotizacion#<token>: lo que ve el cliente del negocio, sin cuenta. Muestra el servicio, el total y el anticipo,
 * y le deja pagarlo con CoDi. "Pagado" solo aparece cuando el banco confirmó el pago al Worker.
 */
export function PublicQuotePage() {
  const [token] = useState(() => tokenFromHash(window.location.hash))
  const queryClient = useQueryClient()
  const key = ['public-quote', token] as const

  const quote = useQuery({
    queryKey: key,
    queryFn: () => getPublicQuote(token ?? ''),
    enabled: token !== null,
    retry: (count, error) => !(error instanceof PublicQuoteError && error.notFound) && count < 2,
    refetchInterval: (query) => {
      const status = query.state.data?.payment?.status
      return status === 'sending' || status === 'pending' ? WAITING_REFETCH_MS : false
    },
  })
  const charge = useMutation({
    mutationFn: ({ method, kind }: { method: 'push' | 'qr'; kind: ChargeKind }) =>
      requestPublicCharge(token ?? '', method, kind),
    onSuccess: (data) => queryClient.setQueryData(key, data),
  })

  if (
    !token ||
    (quote.isError && quote.error instanceof PublicQuoteError && quote.error.notFound)
  ) {
    return (
      <Shell>
        <title>Cotización no disponible · CierreFlow</title>
        <Card>
          <CardHeader>
            <CardTitle>
              <h1 className="text-xl">Esta liga ya no está disponible</h1>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground">
            Puede que haya vencido o que el negocio la haya cambiado. Pídele una nueva.
          </CardContent>
        </Card>
      </Shell>
    )
  }

  if (quote.isPending) {
    return (
      <Shell>
        <div className="space-y-4" aria-busy="true" aria-label="Cargando cotización">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-48 w-full" />
        </div>
      </Shell>
    )
  }

  if (quote.isError) {
    return (
      <Shell>
        <Card>
          <CardContent className="space-y-3 pt-6">
            <p role="alert">{quote.error.message}</p>
            <Button variant="outline" onClick={() => void quote.refetch()}>
              Intentar de nuevo
            </Button>
          </CardContent>
        </Card>
      </Shell>
    )
  }

  const data = quote.data
  return (
    <Shell>
      <title>{`Cotización de ${data.business}`}</title>
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">Cotización de</p>
        <h1 className="text-2xl font-semibold tracking-tight break-words">{data.business}</h1>
      </header>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            <h2 className="break-words">{data.service}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="space-y-3">
            {data.stage && (
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">Avance del trabajo</dt>
                <dd className="text-right font-medium" data-testid="quote-stage">
                  {data.stage}
                </dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">Total del servicio</dt>
              <dd className="numeric text-right">
                {formatCurrency(data.total)}{' '}
                <span className="text-xs text-muted-foreground">más IVA</span>
              </dd>
            </div>
            {data.paid > 0 ? (
              <>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">Ya pagaste</dt>
                  <dd className="numeric text-right">{formatCurrency(data.paid)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 border-t pt-3">
                  <dt className="font-medium">Saldo pendiente</dt>
                  <dd className="numeric text-xl font-semibold" data-testid="quote-balance">
                    {formatCurrency(data.balance)}
                  </dd>
                </div>
              </>
            ) : (
              <div className="flex items-baseline justify-between gap-4 border-t pt-3">
                <dt className="font-medium">Anticipo para autorizar el trabajo</dt>
                <dd className="numeric text-xl font-semibold">{formatCurrency(data.deposit)}</dd>
              </div>
            )}
          </dl>
        </CardContent>
      </Card>
      <PaymentSection
        quote={data}
        pending={charge.isPending}
        error={charge.error?.message ?? null}
        onPay={(method, kind) => charge.mutate({ method, kind })}
      />
    </Shell>
  )
}

function PaymentSection({
  quote,
  pending,
  error,
  onPay,
}: {
  quote: PublicQuote
  pending: boolean
  error: string | null
  onPay: (method: 'push' | 'qr', kind: ChargeKind) => void
}) {
  const payment = quote.payment
  const due = quote.due

  // Ya no hay nada que cobrar: el trabajo quedó pagado.
  if (!due) {
    return (
      <Card role="status">
        <CardContent className="space-y-2 pt-6">
          <p className="flex items-center gap-2 text-lg font-semibold">
            <CircleCheckIcon className="size-6 text-emerald-600" aria-hidden="true" />
            ¡Pago recibido!
          </p>
          <p className="text-muted-foreground">
            Tu banco confirmó tu pago
            {payment?.paidAt && ` del ${formatDateTime(payment.paidAt)}`}. En total pagaste{' '}
            {formatCurrency(quote.paid)} y no tienes saldo pendiente. {quote.business} ya lo tiene
            registrado.
          </p>
        </CardContent>
      </Card>
    )
  }

  if (payment && (payment.status === 'sending' || payment.status === 'pending')) {
    return (
      <Card role="status">
        <CardContent className="space-y-4 pt-6">
          <p className="flex items-center gap-2 font-medium">
            <Spinner aria-hidden="true" />
            Esperando tu pago de {formatCurrency(quote.dueAmount)}
          </p>
          {payment.method === 'qr' && payment.qrImage && (
            <img
              src={`data:image/png;base64,${payment.qrImage}`}
              alt="Código QR de CoDi para pagar el anticipo"
              className="mx-auto size-60 rounded-md border bg-white p-2"
            />
          )}
          <p className="text-sm text-muted-foreground">
            {payment.status === 'sending'
              ? 'Estamos enviando la solicitud al banco.'
              : payment.method === 'push'
                ? `Abre la app de tu banco en el celular terminado en ${quote.pushPhoneLast4 ?? '····'} y acepta la solicitud de CoDi.`
                : payment.qrImage
                  ? 'Escanea el código con la app de tu banco (opción CoDi).'
                  : 'El banco no pudo generar la imagen del código. Espera a que venza y paga con la solicitud a tu celular.'}
          </p>
          <p className="text-sm text-muted-foreground">
            Vence el {formatDateTime(payment.expiresAt)}. Esta página se actualiza sola.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          <h2>
            {due === 'balance'
              ? `Pagar el saldo de ${formatCurrency(quote.dueAmount)} con CoDi`
              : 'Pagar el anticipo con CoDi'}
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {quote.paid > 0 && (
          <div role="status" className="space-y-1">
            <p className="flex items-center gap-2 font-semibold">
              <CircleCheckIcon className="size-5 text-emerald-600" aria-hidden="true" />
              ¡Pago recibido!
            </p>
            <p className="text-sm text-muted-foreground">
              Tu banco confirmó {formatCurrency(quote.paid)}. {quote.business} ya lo tiene
              registrado. Cuando quieras, paga aquí el saldo.
            </p>
          </div>
        )}
        {payment?.status === 'expired' && (
          <p role="status" className="text-sm font-medium">
            La solicitud anterior venció sin pagarse. No se cobró nada.
          </p>
        )}
        {payment?.status === 'failed' && (
          <p role="status" className="text-sm font-medium">
            El banco no aceptó la solicitud anterior. No se cobró nada.
          </p>
        )}
        {!quote.canPay ? (
          <p className="text-muted-foreground">
            {quote.paid > 0
              ? `Por ahora este monto no se puede pagar en línea. Contacta a ${quote.business} para pagar el saldo de otra forma.`
              : 'Este negocio todavía no puede recibir pagos con CoDi. Contáctalo para pagar de otra forma.'}
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              El pago va directo a la cuenta de {quote.business}. Necesitas CoDi activo en la app de
              tu banco.
            </p>
            <div className="flex flex-col gap-2">
              {quote.pushPhoneLast4 && (
                <Button disabled={pending} aria-busy={pending} onClick={() => onPay('push', due)}>
                  {pending ? <Spinner aria-hidden="true" /> : <SmartphoneIcon aria-hidden="true" />}
                  Recibir la solicitud en mi celular terminado en {quote.pushPhoneLast4}
                </Button>
              )}
              <Button
                variant={quote.pushPhoneLast4 ? 'outline' : 'default'}
                disabled={pending}
                onClick={() => onPay('qr', due)}
              >
                <QrCodeIcon aria-hidden="true" />
                Pagar con código QR
              </Button>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {quote.paid === 0 && (
              <p className="text-xs text-muted-foreground">
                Liga válida hasta el {formatDateTime(quote.expiresAt)}.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
