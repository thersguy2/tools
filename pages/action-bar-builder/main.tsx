import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/action-bar/app'
import '@/styles/globals.css'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
