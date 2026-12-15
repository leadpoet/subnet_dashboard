'use client'

import { useCallback, useEffect, useRef } from 'react'

/** Coalesce refreshes of the same target. A new page can start immediately. */
export function useVisiblePolling(
  poll: (signal: AbortSignal) => Promise<void> | void,
  intervalMs: number,
  { enabled = true }: { enabled?: boolean } = {},
) {
  // Survives effect cleanup when a kept-mounted panel is briefly deactivated.
  const inFlight = useRef<{ poll: typeof poll; request: Promise<void> } | null>(null)

  const refreshNow = useRef<(() => Promise<void>) | null>(null)

  useEffect(() => {
    if (!enabled) return

    const controller = new AbortController()
    const { signal } = controller
    let timer: number | undefined
    let waitingForFlight = false
    const visible = () => !signal.aborted && document.visibilityState === 'visible'

    const refresh = async () => {
      window.clearTimeout(timer)
      if (!visible()) return

      if (inFlight.current?.poll === poll) {
        // A request started before hiding can finish normally. Coalesce rapid
        // visibility changes into one fresh read after that request completes.
        if (waitingForFlight) return
        waitingForFlight = true
        await inFlight.current.request
        waitingForFlight = false
        if (visible()) void refresh()
        return
      }

      const request = Promise.resolve()
        .then(() => {
          if (visible()) return poll(signal)
        })
        // Callers own their error UI. A rejected refresh must remain retryable.
        .catch(() => {})
      inFlight.current = { poll, request }
      await request
      if (inFlight.current?.request === request) inFlight.current = null

      if (visible()) {
        timer = window.setTimeout(() => void refresh(), intervalMs)
      }
    }

    // A manual request can join the current read. Resuming a hidden tab still
    // needs a fresh read after any request started before it went into hiding.
    refreshNow.current = () => inFlight.current?.poll === poll ? inFlight.current.request : refresh()
    document.addEventListener('visibilitychange', refresh)
    void refresh()

    return () => {
      refreshNow.current = null
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [enabled, intervalMs, poll])

  return useCallback(() => refreshNow.current?.() ?? Promise.resolve(), [])
}
