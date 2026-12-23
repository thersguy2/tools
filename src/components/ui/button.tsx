import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

// A raised key: a solid lower edge that sinks when pressed, and gold on hover.
export const buttonVariants = cva(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 py-1.5 text-base font-medium shadow-[0_3px_0_var(--edge)] transition-[transform,box-shadow,border-color,background-color] outline-none hover:border-gold hover:shadow-[0_3px_0_var(--edge),0_0_0_1px_var(--gold)] active:translate-y-[3px] active:shadow-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'border-primary bg-primary text-primary-foreground font-bold',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground',
        ghost: 'border-transparent bg-transparent shadow-none hover:bg-accent hover:shadow-none',
      },
    },
    defaultVariants: { variant: 'secondary' },
  },
)

export function Button({ className, variant, type = 'button', ...props }: ComponentProps<'button'> & VariantProps<typeof buttonVariants>) {
  return <button data-slot="button" type={type} className={cn(buttonVariants({ variant }), className)} {...props} />
}
