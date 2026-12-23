import { Check, ChevronsUpDown } from 'lucide-react'
import { Select as SelectPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const Select = SelectPrimitive.Root
export const SelectValue = SelectPrimitive.Value

export function SelectTrigger({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn('flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border-2 border-input bg-secondary px-3 text-left text-base text-secondary-foreground outline-none hover:border-gold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45 data-[state=open]:border-gold [&>span]:truncate', className)}
      {...props}
    >
      {children}
      <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
    </SelectPrimitive.Trigger>
  )
}
export function SelectContent({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content position="popper" sideOffset={6} className={cn('z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden rounded-lg border border-gold bg-popover text-popover-foreground shadow-xl', className)} {...props}>
        <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}
export function SelectItem({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item className={cn('relative flex min-h-10 items-center rounded-sm py-1.5 pr-3 pl-9 text-base outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground', className)} {...props}>
      <SelectPrimitive.ItemIndicator className="absolute left-3"><Check className="size-4 text-gold-ink" /></SelectPrimitive.ItemIndicator>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}
