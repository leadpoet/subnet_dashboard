'use client'

import { useEffect, useState, type ReactNode } from 'react'

type CopyButtonProps = {
  value: string
  label: string
  className: string
  children: ReactNode
}

export function CopyButton({ value, label, className, children }: CopyButtonProps) {
  // A second success needs its own timeout even if React batches both updates.
  const [feedback, setFeedback] = useState<{ message: string } | null>(null)
  const message = feedback?.message
  const pending = message === 'Copying…'

  useEffect(() => {
    if (!feedback || pending) return
    const timer = window.setTimeout(() => setFeedback(null), 1500)
    return () => window.clearTimeout(timer)
  }, [feedback, pending])

  async function copy() {
    setFeedback({ message: 'Copying…' })
    try {
      await navigator.clipboard.writeText(value)
      setFeedback({ message: 'Copied' })
    } catch {
      setFeedback({ message: 'Copy failed' })
    }
  }

  return (
    <button type="button" title={value} aria-label={message || label} disabled={pending}
      onClick={copy} className={`relative inline-flex items-center font-mono transition-colors ${className}`}>
      <span className={message ? 'invisible' : undefined}>{children}</span>
      <span role="status" className="absolute whitespace-nowrap">{message}</span>
    </button>
  )
}
