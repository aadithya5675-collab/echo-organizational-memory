import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Echo from './Echo.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Echo />
  </StrictMode>,
)
