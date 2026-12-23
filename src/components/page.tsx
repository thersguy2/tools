import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** The width every page shares. */
export const WIDE = 'mx-auto max-w-[1180px] px-[max(16px,4vw)]'

/** Switches light and dark. The first choice follows the device; after that every page remembers the button. */
function ModeButton() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.mode === 'dark')
  useEffect(() => { document.documentElement.dataset.mode = dark ? 'dark' : 'light' }, [dark])
  useEffect(() => {
    const other = (e: StorageEvent) => { if (e.key === 'shelf-mode' && e.newValue) setDark(e.newValue === 'dark') }
    addEventListener('storage', other)
    return () => removeEventListener('storage', other)
  }, [])
  const change = () => {
    setDark(!dark)
    try { localStorage.setItem('shelf-mode', dark ? 'light' : 'dark') } catch { /* only a convenience */ }
  }
  return <Button onClick={change}>{dark ? 'Light mode' : 'Dark mode'}</Button>
}

/** The pegboard and white shelf that every page sits on. Tool pages add a link back and their own buttons. */
export function Page({ title, summary, back, actions, children }: { title: string; summary: string; back?: boolean; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="pegboard min-h-dvh">
      <header className={cn('border-b-[10px] border-(--lip) bg-secondary shadow-[0_5px_0_var(--edge),0_14px_22px_var(--shade)]', back ? 'pt-5 pb-5' : 'pt-9 pb-7')}>
        <div className={cn(WIDE, 'flex flex-wrap items-end justify-between gap-x-6 gap-y-4')}>
          <div>
            {back && <a href="../" className="mb-1 inline-block rounded-sm text-muted-foreground underline decoration-border underline-offset-4 outline-none hover:text-gold-ink hover:decoration-gold focus-visible:outline-3 focus-visible:outline-ring">All tools</a>}
            <h1 className={cn('mb-2 leading-[1.05] font-bold tracking-tight', back ? 'text-[clamp(32px,5vw,42px)]' : 'text-[clamp(36px,6vw,52px)]')}>{title}</h1>
            <p className="text-muted-foreground">{summary}</p>
          </div>
          <div className="flex flex-wrap gap-2.5">{actions}<ModeButton /></div>
        </div>
      </header>
      {children}
    </div>
  )
}
