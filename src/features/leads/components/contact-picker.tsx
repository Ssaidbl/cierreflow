import { SearchIcon, UserIcon, XIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useContactOption, useContactOptions } from '@/features/leads/hooks'
import { useDebouncedValue } from '@/hooks/use-debounced-value'

/**
 * Elegir el contacto de una oportunidad: se busca por nombre, correo, teléfono o empresa y se elige de la
 * lista. Sin búsqueda muestra los contactos más recientes.
 */
export function ContactPicker({
  organizationId,
  value,
  onChange,
  inputId,
  invalid,
  describedBy,
}: {
  organizationId: string
  value: string
  onChange: (contactId: string) => void
  inputId: string
  invalid: boolean
  describedBy?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const debounced = useDebouncedValue(search.trim(), 250)
  const selected = useContactOption(organizationId, value)
  const options = useContactOptions(organizationId, debounced, value === '')
  const resultsId = `${inputId}-results`

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-lg border p-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
          <UserIcon className="size-4 text-muted-foreground" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          {selected.isPending ? (
            <Skeleton className="h-4 w-40" />
          ) : selected.data ? (
            <>
              <p id={inputId} className="truncate text-sm font-medium" tabIndex={-1}>
                {selected.data.display_name}
              </p>
              {selected.data.company_name && (
                <p className="truncate text-xs text-muted-foreground">
                  {selected.data.company_name}
                </p>
              )}
            </>
          ) : (
            <p id={inputId} className="text-sm text-muted-foreground" tabIndex={-1}>
              Este contacto ya no está disponible. Elige otro.
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onChange('')
            setSearch('')
            // El campo de búsqueda aparece en el siguiente render.
            setTimeout(() => inputRef.current?.focus(), 0)
          }}
        >
          <XIcon aria-hidden="true" />
          Cambiar contacto
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          ref={inputRef}
          id={inputId}
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Busca por nombre, correo, teléfono o empresa"
          className="pl-8"
          autoComplete="off"
          aria-invalid={invalid}
          aria-describedby={describedBy}
          aria-controls={resultsId}
        />
      </div>
      <div id={resultsId} aria-live="polite">
        {options.isPending ? (
          <div className="space-y-2" aria-busy="true" aria-label="Buscando contactos">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : options.isError ? (
          <p className="text-sm text-destructive">No pudimos buscar contactos. Intenta de nuevo.</p>
        ) : options.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {debounced
              ? 'No encontramos contactos con esa búsqueda. '
              : 'Todavía no tienes contactos. '}
            <Link
              to={`/app/${organizationId}/contactos/nuevo`}
              className="font-medium text-foreground underline underline-offset-4"
            >
              Agrega un contacto
            </Link>{' '}
            y vuelve aquí.
          </p>
        ) : (
          <ul
            aria-label={debounced ? 'Contactos encontrados' : 'Contactos recientes'}
            className="divide-y rounded-lg border"
          >
            {options.data.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  onClick={() => onChange(option.id)}
                  className="flex w-full flex-col items-start px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Elegir a ${option.display_name}`}
                >
                  <span className="text-sm font-medium">{option.display_name}</span>
                  {option.company_name && (
                    <span className="text-xs text-muted-foreground">{option.company_name}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
