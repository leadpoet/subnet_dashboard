import os from 'node:os'
import { NextResponse } from 'next/server'
import { fetchPublicArenaJson } from '@/lib/arena-public-proxy'
import { getMetagraphCacheHealth, warmMetagraphSnapshot } from '@/lib/metagraph'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_CACHE_AGE_MS = 10 * 60 * 1000
const DEFAULT_MAX_RSS_MB = 1_300
const DEFAULT_MIN_FREE_MEMORY_MB = 192

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export async function GET() {
  const checkedAt = new Date().toISOString()
  const rssMb = process.memoryUsage().rss / (1024 * 1024)
  const freeMemoryMb = os.freemem() / (1024 * 1024)
  const maxRssMb = positiveNumber(process.env.HEALTH_MAX_RSS_MB, DEFAULT_MAX_RSS_MB)
  const minFreeMemoryMb = positiveNumber(
    process.env.HEALTH_MIN_FREE_MEMORY_MB,
    DEFAULT_MIN_FREE_MEMORY_MB,
  )

  // Deploy probes allow 10s. Give both reads the same 8s window and let a slow
  // shared snapshot finish for the next probe without cancelling other callers.
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>((resolve) => { timer = setTimeout(resolve, 8_000) })
  const [arena] = await Promise.allSettled([
    fetchPublicArenaJson('/arena/v1/current'),
    Promise.race([warmMetagraphSnapshot(), deadline]),
  ])
  clearTimeout(timer)

  const arenaStatus = arena.status === 'fulfilled' ? arena.value.status : null
  const arenaOk = arenaStatus !== null && arenaStatus >= 200 && arenaStatus < 300
  let arenaDetail: string | null = null
  if (arena.status === 'rejected') {
    arenaDetail = arena.reason instanceof Error ? arena.reason.message : 'Arena readiness check failed'
  } else if (!arenaOk) {
    arenaDetail = `Arena returned HTTP ${arenaStatus}`
  }

  // Only the retained cache's availability and age determine snapshot health.
  const metagraph = getMetagraphCacheHealth()
  const metagraphOk = metagraph.available && (metagraph.ageMs ?? Infinity) <= MAX_CACHE_AGE_MS
  const memoryOk = rssMb <= maxRssMb && freeMemoryMb >= minFreeMemoryMb
  const ok = arenaOk && metagraphOk && memoryOk

  return NextResponse.json(
    {
      ok,
      status: ok ? 'ready' : 'degraded',
      buildVersion: process.env.DASHBOARD_BUILD_VERSION || null,
      checks: {
        arena: { ok: arenaOk, status: arenaStatus, detail: arenaDetail },
        metagraphCache: {
          ok: metagraphOk,
          ageMs: metagraph.ageMs,
          refreshing: metagraph.refreshing,
          totalNeurons: metagraph.totalNeurons,
        },
        memory: {
          ok: memoryOk,
          rssMb: Math.round(rssMb),
          maxRssMb,
          freeMemoryMb: Math.round(freeMemoryMb),
          minFreeMemoryMb,
        },
      },
      checkedAt,
    },
    {
      status: ok ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
