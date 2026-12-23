import { Slider as SliderPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

// A mixing-desk fader: thin groove, upright handle with a centre line.
export function Slider({ className, 'aria-label': label, ...props }: ComponentProps<typeof SliderPrimitive.Root>) {
  return (
    <SliderPrimitive.Root data-slot="slider" className={cn('relative flex h-11 w-full touch-none items-center select-none data-[disabled]:opacity-45', className)} {...props}>
      <SliderPrimitive.Track className="relative h-1.5 w-full grow rounded-full bg-edge ring-1 ring-border">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-primary" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb aria-label={label} className="flex h-7 w-4 items-center justify-center rounded-[5px] border border-border bg-foreground outline-none after:h-4 after:w-0.5 after:bg-background hover:border-gold hover:ring-1 hover:ring-gold focus-visible:ring-3 focus-visible:ring-ring" />
    </SliderPrimitive.Root>
  )
}
