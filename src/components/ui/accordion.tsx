import { Plus } from 'lucide-react'
import { Accordion as AccordionPrimitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Accordion = AccordionPrimitive.Root

export function AccordionItem({ className, ...props }: ComponentProps<typeof AccordionPrimitive.Item>) {
  return <AccordionPrimitive.Item data-slot="accordion-item" className={cn('border-t', className)} {...props} />
}
export function AccordionTrigger({ children, note, className, ...props }: ComponentProps<typeof AccordionPrimitive.Trigger> & { note?: ReactNode }) {
  return (
    <AccordionPrimitive.Header>
      <AccordionPrimitive.Trigger className={cn('group flex min-h-12 w-full items-center gap-3 rounded-sm px-1 text-left text-lg font-bold outline-none hover:text-gold-ink focus-visible:outline-3 focus-visible:outline-ring', className)} {...props}>
        <Plus className="size-4 shrink-0 text-gold-ink transition-transform group-data-[state=open]:rotate-45" />
        <span className="grow">{children}</span>
        {note != null && <span className="text-base font-normal text-muted-foreground">{note}</span>}
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  )
}
export function AccordionContent({ className, ...props }: ComponentProps<typeof AccordionPrimitive.Content>) {
  return <AccordionPrimitive.Content className={cn('pb-5', className)} {...props} />
}
