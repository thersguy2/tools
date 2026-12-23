import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Card, CardDescription, CardTitle } from '@/components/ui/card'
import { Page, WIDE } from '@/components/page'
import { tools } from '@/tools'
import '@/styles/globals.css'

// #mine shows hidden tools in this browser from then on; #public hides them again.
function readMine() {
  const mine = location.hash === '#mine'
  try {
    if (mine) localStorage.setItem('shelf-mine', '1')
    if (location.hash === '#public') localStorage.removeItem('shelf-mine')
    return localStorage.getItem('shelf-mine') === '1'
  } catch {
    return mine
  }
}

function Shelf() {
  const [mine, setMine] = useState(readMine)
  useEffect(() => {
    const update = () => setMine(readMine())
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])

  return (
    <Page title="Tool shelf" summary="Even the smallest shelves can be useful">
      <main className={WIDE}>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-x-8 gap-y-13 pt-16 pb-18">
          {tools.filter((tool) => mine || !tool.hidden).map((tool) => (
            <li key={tool.href} className="relative before:absolute before:-top-[15px] before:left-1/2 before:z-10 before:-ml-1.5 before:h-7 before:w-3 before:rounded-md before:bg-linear-to-r before:from-white before:to-[#9db8cc] before:shadow-[0_2px_4px_#35597855]">
              <a href={tool.href} className="group block h-full rounded-lg outline-none focus-visible:outline-3 focus-visible:outline-offset-6 focus-visible:outline-ring">
                <Card className="h-full min-h-34 p-6 pt-7 shadow-[0_1px_2px_var(--shade),0_10px_24px_var(--shade)] transition-[transform,box-shadow,background-color] group-hover:-translate-y-px group-hover:bg-accent group-hover:shadow-[0_0_0_1.5px_var(--gold),0_12px_26px_var(--shade)] group-focus-visible:bg-accent group-active:translate-y-0 group-active:brightness-97">
                  <CardTitle className="mb-1.5">{tool.name}</CardTitle>
                  <CardDescription>{tool.summary}</CardDescription>
                </Card>
              </a>
            </li>
          ))}
          <li className="grid min-h-34 place-items-center rounded-lg border-2 border-dashed border-input font-medium text-muted-foreground">Room for the next one</li>
        </ul>
      </main>
    </Page>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Shelf /></StrictMode>)
