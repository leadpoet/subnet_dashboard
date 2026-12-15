'use client'

import { useState } from 'react'

export function RetryButton({ retry, children }: { retry: () => Promise<void>; children: string }) {
  const [pending, setPending] = useState(false)

  async function handleRetry() {
    setPending(true)
    try {
      await retry()
    } finally {
      setPending(false)
    }
  }

  return (
    <button type="button" className="ml-2 underline" disabled={pending} onClick={handleRetry}>
      {pending ? 'Retrying…' : children}
    </button>
  )
}
