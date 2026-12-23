import { Switch as SwitchPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

// A rocker switch: square-shouldered, with the lit side showing the state.
export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn('relative h-7 w-13 shrink-0 rounded-[8px] border-2 border-input bg-edge outline-none transition-colors before:absolute before:-inset-2 hover:border-gold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=checked]:bg-primary', className)}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block h-full w-5 rounded-[5px] bg-foreground transition-transform data-[state=checked]:translate-x-7 data-[state=checked]:bg-primary-foreground" />
    </SwitchPrimitive.Root>
  )
}
