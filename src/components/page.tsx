import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The width every page shares. */
export const WIDE = 'mx-auto max-w-[1180px] px-[max(16px,4vw)]'

/** The pegboard and white shelf that every page sits on. Tool pages add a link back and their own buttons. */
export function Page({ title, summary, back, actions, children }: { title: string; summary: string; back?: boolean; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="pegboard min-h-dvh">
      <header className={cn('border-b-[10px] border-white bg-secondary shadow-[0_5px_0_var(--edge),0_14px_22px_#4a749533]', back ? 'pt-5 pb-5' : 'pt-9 pb-7')}>
        <div className={cn(WIDE, 'flex flex-wrap items-end justify-between gap-x-6 gap-y-4')}>
          <div>
            {back && <a href="../" className="mb-1 inline-block rounded-sm text-muted-foreground underline decoration-border underline-offset-4 outline-none hover:text-gold-ink hover:decoration-gold focus-visible:outline-3 focus-visible:outline-ring">All tools</a>}
            <h1 className={cn('mb-2 leading-[1.05] font-bold tracking-tight', back ? 'text-[clamp(32px,5vw,42px)]' : 'text-[clamp(36px,6vw,52px)]')}>{title}</h1>
            <p className="text-muted-foreground">{summary}</p>
          </div>
          {actions && <div className="flex flex-wrap gap-2.5">{actions}</div>}
        </div>
      </header>
      {children}
    </div>
  )
}
