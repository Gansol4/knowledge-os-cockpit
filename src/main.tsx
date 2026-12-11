import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Depois de uma nova publicação, uma página aberta há mais tempo pede ficheiros (ex: o gerador do PowerPoint)
// que já não existem: recarrega uma vez para ir buscar a versão nova.
window.addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('kos-reload-at') || 0)
  if (Date.now() - last < 30_000) return // já recarregou há pouco: deixa o erro aparecer
  e.preventDefault()
  sessionStorage.setItem('kos-reload-at', String(Date.now()))
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
