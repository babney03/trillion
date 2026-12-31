import '@fontsource/marcellus/400.css'
import '@fontsource-variable/figtree/wght.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { dayOf } from './data/dates'
import { sample } from './data/sample'
import { StoreProvider } from './data/store'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider initial={sample(dayOf(new Date()))}>
      <App />
    </StoreProvider>
  </StrictMode>,
)
