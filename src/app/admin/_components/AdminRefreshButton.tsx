'use client'

import { useEffect, useState } from 'react'
import { useVisiblePolling } from '@/lib/hooks/useVisiblePolling'
import { RefreshCw } from 'lucide-react'

export function useAdminPolling(read: (signal: AbortSignal) => Promise<void>) {
  const refresh = useVisiblePolling(read, 30_000)
  useEffect(() => {
    const handleAdminRefresh = (event: Event) => {
      const { promises } = (event as CustomEvent<{ promises: Promise<unknown>[] }>).detail
      promises.push(refresh())
    }
    window.addEventListener('subnet71-admin-refresh', handleAdminRefresh)
    return () => window.removeEventListener('subnet71-admin-refresh', handleAdminRefresh)
  }, [refresh])
  return refresh
}

export function AdminRefreshButton() {
  const [isRefreshing, setIsRefreshing] = useState(false)

  return (
    <button
      type="button"
      disabled={isRefreshing}
      aria-busy={isRefreshing}
      onClick={() => {
        const promises: Promise<unknown>[] = []
        window.dispatchEvent(new CustomEvent('subnet71-admin-refresh', { detail: { promises } }))
        if (promises.length === 0) return
        setIsRefreshing(true)
        void Promise.allSettled(promises).finally(() => setIsRefreshing(false))
      }}
      className="group inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] transition-colors hover:text-gold disabled:opacity-60"
      style={{
        borderColor: 'var(--surface-border)',
        background: 'var(--surface)',
        color: 'var(--text-secondary)',
      }}
      title="Refresh admin data"
    >
      <RefreshCw className="h-3 w-3 group-disabled:animate-spin" />
      Refresh
    </button>
  )
}
