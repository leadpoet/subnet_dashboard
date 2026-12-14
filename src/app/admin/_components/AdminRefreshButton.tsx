'use client'

import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'

export function AdminRefreshButton() {
  const [isRefreshing, setIsRefreshing] = useState(false)

  return (
    <button
      type="button"
      disabled={isRefreshing}
      onClick={() => {
        const promises: Promise<unknown>[] = []
        window.dispatchEvent(new CustomEvent('subnet71-admin-refresh', { detail: { promises } }))
        if (promises.length === 0) return
        setIsRefreshing(true)
        void Promise.allSettled(promises).finally(() => setIsRefreshing(false))
      }}
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] transition-colors hover:text-gold"
      style={{
        borderColor: 'var(--surface-border)',
        background: 'var(--surface)',
        color: 'var(--text-secondary)',
      }}
      title="Refresh admin data"
    >
      <RefreshCw className={cn('h-3 w-3', isRefreshing ? 'animate-spin' : '')} />
      Refresh
    </button>
  )
}
