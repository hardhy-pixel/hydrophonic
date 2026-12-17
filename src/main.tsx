import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/outfit'
import '@fontsource-variable/lora/wght.css'
import '@fontsource-variable/lora/wght-italic.css'
import './index.css'
import App from './App.tsx'
import { startAppUpdates } from './appUpdate'
import { backfillBatchTasks } from './batchTasks'
import { migrateFromV1 } from './migrate'
import { startSync } from './sync'

startAppUpdates()

// Copy data from the old database once (before the first screen shows), then start syncing.
migrateFromV1()
  .catch((e) => console.error('Moving data to the new database failed; the old data is untouched.', e))
  .then(() => backfillBatchTasks())
  .catch((e) => console.error('Adding batch tasks failed.', e))
  .finally(() => {
    startSync()
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
