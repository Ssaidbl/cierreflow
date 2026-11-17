import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'

type SubmitButtonProps = ComponentProps<typeof Button> & { isLoading: boolean; loadingText: string }

export function SubmitButton({
  isLoading,
  loadingText,
  children,
  disabled,
  ...props
}: SubmitButtonProps) {
  return (
    <Button type="submit" disabled={disabled ?? isLoading} aria-busy={isLoading} {...props}>
      {isLoading ? (
        <>
          <Spinner aria-hidden="true" />
          {loadingText}
        </>
      ) : (
        children
      )}
    </Button>
  )
}
