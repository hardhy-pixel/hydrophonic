import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { migrateFromV1 } from './migrate'
import { startSync } from './sync'

// Copy data from the old database once (before the first screen shows), then start syncing.
migrateFromV1()
  .catch((e) => console.error('Moving data to the new database failed; the old data is untouched.', e))
  .finally(() => {
    startSync()
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
