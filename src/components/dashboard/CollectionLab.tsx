'use client'

import { useCallback, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { ENROLLMENT_GUIDE, KEY_PRIVACY_NOTICE, SALES_AGENT, isCollectionStatus, type CollectionStatus } from '@/lib/collection'
import { MinerContributions } from '@/components/dashboard/MinerContributions'
import { useVisiblePolling } from '@/lib/hooks/useVisiblePolling'

const steps = [
  ['Register a key', 'Use your registered miner wallet and an OpenRouter key to fund the sales sandbox.'],
  ['Set a total limit', 'Sign once for the amount you want to spend. Your key can fund multiple experiments until the limit is used or you revoke it.'],
  ['Fund agent runs', 'We assign the models and scenarios, and record the available reasoning, tool calls, evidence and decisions.'],
  ['Earn emissions', 'Under the new funding terms, your target is 1.3× the settled OpenRouter cost of each verified complete run, including runs where the agent gets the task wrong. Previously assigned jobs keep their agreed rate.'],
] as const

export function CollectionLab({ active = true }: { active?: boolean }) {
  return (
    <main className="pb-16 md:pb-24">
      <div className="grid items-center gap-9 border-b border-[var(--line)] py-10 md:grid-cols-[minmax(0,1.35fr)_minmax(17rem,0.75fr)] md:gap-14 md:py-16 lg:gap-24">
        <section aria-labelledby="fund-heading">
          <h1 id="fund-heading" className="max-w-[12ch] font-display text-[clamp(3rem,6.4vw,5.25rem)] font-medium leading-[0.98] tracking-[-0.065em] text-[var(--white)]">
            Fund a <span className="whitespace-nowrap">sales agent.</span>
          </h1>
          <p className="mt-5 max-w-[51ch] text-base leading-relaxed text-[var(--muted)] md:text-lg">
            Use your OpenRouter credits to fund sales research. Our agent checks company evidence and records its decisions. Verified work earns subnet emissions.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2">
            <a href={SALES_AGENT} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-[var(--platinum)] hover:underline">View the agent <ArrowUpRight aria-hidden="true" size={14} /></a>
          </div>
        </section>

        <CollectionStatusPanel active={active} />
      </div>

      <section aria-labelledby="how-it-works" className="pt-9 md:pt-12">
        <h2 id="how-it-works" className="font-display text-2xl font-medium tracking-[-0.04em] text-[var(--white)] md:text-3xl">How it works</h2>
        <ol className="mt-6 grid gap-y-6 sm:grid-cols-2 sm:gap-x-8 lg:grid-cols-4">
          {steps.map(([title, detail], i) => (
            <li key={title} className="border-t border-[var(--line-2)] pt-4">
              <span aria-hidden="true" className="font-mono text-xs text-[var(--muted-2)]">0{i + 1}</span>
              <h3 className="mt-2 font-display text-lg font-medium tracking-[-0.025em] text-[var(--platinum)]">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{detail}</p>
            </li>
          ))}
        </ol>
        <p className="mt-5 text-sm leading-relaxed text-[var(--muted)]">
          {KEY_PRIVACY_NOTICE}{' '}
          <a className="underline underline-offset-4 hover:text-[var(--white)]" href={ENROLLMENT_GUIDE}>Read the miner guide</a>
        </p>
      </section>
      <MinerContributions active={active} />
    </main>
  )
}

function CollectionStatusPanel({ active }: { active: boolean }) {
  const [status, setStatus] = useState<CollectionStatus | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null)
  const refreshFailed = failedAttempt !== null
  const retrying = refreshFailed && failedAttempt !== attempt

  const refresh = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch('/api/collection/status', { signal, cache: 'no-store' })
      if (!response.ok) throw new Error('Status unavailable')
      const data: unknown = await response.json()
      if (signal.aborted) return
      if (!isCollectionStatus(data)) throw new Error('Invalid status')
      setStatus(data)
      setFailedAttempt(null)
    } catch {
      if (!signal.aborted) setFailedAttempt(attempt)
    }
  }, [attempt])
  useVisiblePolling(refresh, 60_000, { enabled: active })

  const pending = refreshFailed ? 'Unavailable' : 'Checking…'
  const activity = status ? (status.running_runs === 0 ? 'Idle' : `${status.running_runs.toLocaleString('en-US')} running`) : pending

  return (
    <section aria-labelledby="collection-status" className="rounded-xl border border-[var(--line-2)] bg-[var(--surface)] px-5 py-5 md:px-7 md:py-6">
      <h2 id="collection-status" className="text-sm font-medium text-[var(--platinum)]">Collection status</h2>
      <dl className="mt-5">
        <div className="mb-5 flex items-baseline gap-3">
          <dt className="order-2 text-sm text-[var(--muted)]">Verified miner-funded runs</dt>
          <dd className="font-display text-[3.25rem] font-medium leading-none tracking-[-0.065em] text-[var(--white)]">{status ? status.verified_runs.toLocaleString('en-US') : '—'}</dd>
        </div>
        <StatusRow label="Paid enrollment" value={status ? (status.paid_enrollment_open ? 'Open' : 'Closed') : pending} />
        <StatusRow label="Funded run activity" value={activity} />
        <StatusRow label="Champion rewards" value={status ? (status.champion_rewards_off ? 'Off' : 'On') : pending} />
      </dl>
      <p role="status" className="mt-4 text-xs leading-relaxed text-[var(--muted-2)]">
        {statusMessage(status, refreshFailed)}
        {refreshFailed && (
          <button type="button" className="ml-2 underline" disabled={retrying} onClick={() => setAttempt(attempt + 1)}>
            {retrying ? 'Retrying…' : 'Retry status'}
          </button>
        )}
      </p>
    </section>
  )
}

function statusMessage(status: CollectionStatus | null, refreshFailed: boolean) {
  if (!status) return refreshFailed ? 'Live status is temporarily unavailable.' : 'Checking live status…'
  if (status.run_counts_stale) {
    return <>{refreshFailed && 'Refresh unavailable. '}Run counts delayed. Showing the last available counts.</>
  }
  const time = new Date(status.as_of).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
  })
  return <>{refreshFailed ? 'Refresh unavailable. Last confirmed ' : 'Updated '}<time dateTime={status.as_of}>{time} UTC</time></>
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-baseline justify-between gap-3 border-t border-[var(--line)] py-2.5 text-sm">
    <dt className="text-[var(--muted)]">{label}</dt>
    <dd className="text-right font-medium text-[var(--platinum)]">{value}</dd>
  </div>
}
