import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { reloadWhenFilesAreGone, startServiceWorker } from './lib/app-update.ts'
import { ThemeProvider } from './lib/theme.tsx'

reloadWhenFilesAreGone()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // This file's built name changes with every version, and sw.js is stamped with it.
    const build = new URL(import.meta.url).pathname.split('/').pop() ?? ''
    startServiceWorker(build).catch(() => undefined)
  })
}
