import { registerSW } from 'virtual:pwa-register'

// The app is saved on the device so it works without signal. On its own the browser only looks
// for a new version when the app starts, and shows it after a second reload. Here we look on start,
// every 10 minutes and whenever the app comes back to the screen; a new version then takes over
// and the page reloads by itself (local data is in the device database, so nothing is lost).

/** Short id of this build (the git commit when built by the deploy workflow). */
export const APP_VERSION: string = __APP_VERSION__

const CHECK_EVERY_MS = 10 * 60_000

export function startAppUpdates(): void {
  if (!('serviceWorker' in navigator)) return
  registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
      if (!registration) return
      const check = () => {
        if (navigator.onLine) void registration.update().catch(() => {})
      }
      setInterval(check, CHECK_EVERY_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
      })
    },
  })
}
