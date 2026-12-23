import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn('h-11 w-full min-w-0 rounded-lg border-2 border-input bg-secondary px-3 text-base text-secondary-foreground outline-none hover:border-gold focus-visible:border-gold focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-45', className)}
      {...props}
    />
  )
}
