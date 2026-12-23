import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function ToggleGroup({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return <ToggleGroupPrimitive.Root data-slot="toggle-group" className={cn('grid auto-cols-fr grid-flow-col gap-1 rounded-lg border-2 border-input bg-edge p-1', className)} {...props} />
}
export function ToggleGroupItem({ className, ...props }: ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return <ToggleGroupPrimitive.Item className={cn('flex min-h-9 items-center justify-center gap-2 rounded-sm px-3 text-base outline-none hover:ring-2 hover:ring-gold focus-visible:ring-3 focus-visible:ring-ring data-[state=on]:bg-secondary data-[state=on]:font-bold', className)} {...props} />
}
