import { fetchPublicArenaJson, invalidPublicArenaId, NO_STORE_HEADERS, publicArenaId } from '@/lib/arena-public-proxy'
import { normalizeCompetitionSubmissions } from '@/lib/research-lab-competition'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, context: { params: Promise<{ roundId: string }> }) {
  const roundId = publicArenaId((await context.params).roundId)
  if (!roundId) return invalidPublicArenaId('round')
  try {
    const { body, status } = await fetchPublicArenaJson(`/arena/v1/rounds/${encodeURIComponent(roundId)}/submissions`)
    if (status !== 200) return NextResponse.json(body, { status, headers: NO_STORE_HEADERS })
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Arena returned invalid public data.' }, { status: 502, headers: NO_STORE_HEADERS })
    }
    const source = body as { round_id?: unknown; submissions?: unknown }
    if (source.round_id !== roundId || !Array.isArray(source.submissions)) {
      return NextResponse.json({ error: 'Arena returned invalid public data.' }, { status: 502, headers: NO_STORE_HEADERS })
    }
    if (source.submissions.some((value) => !value || typeof value !== 'object' || Array.isArray(value))) {
      return NextResponse.json({ error: 'Arena returned invalid public data.' }, { status: 502, headers: NO_STORE_HEADERS })
    }

    // Add display context only; keep the gateway's competition status unchanged.
    await Promise.all(source.submissions.map(async (value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return
      const submission = value as { status?: unknown; submission_id?: unknown; failure_reason?: unknown }
      if (submission.status !== 'scoring_failed' || typeof submission.submission_id !== 'string') return
      const submissionId = publicArenaId(submission.submission_id)
      if (!submissionId) return
      const normalized = normalizeCompetitionSubmissions({ submissions: [submission] })[0]
      const reasons = normalized?.evaluation?.failureReasons
      if (reasons?.length && (reasons.length > 1 || reasons[0] !== 'unknown')) return
      const detail = await fetchPublicArenaJson(`/arena/v1/rounds/${encodeURIComponent(roundId)}/results/${encodeURIComponent(submissionId)}`)
        .catch(() => null)
      if (!detail || detail.status !== 200 || !detail.body || typeof detail.body !== 'object' || Array.isArray(detail.body)) return
      const result = detail.body as { round_id?: unknown; submission_id?: unknown; run_results?: unknown }
      if (result.round_id !== roundId || result.submission_id !== submissionId) return
      if (Array.isArray(result.run_results) && result.run_results.some((run: unknown) => run && typeof run === 'object' && (run as { terminal_status?: unknown }).terminal_status === 'credential_error')) {
        submission.failure_reason = 'credential_error'
      }
    }))
    return NextResponse.json(body, { status, headers: NO_STORE_HEADERS })
  } catch {
    return NextResponse.json({ error: 'Arena is temporarily unavailable.' }, { status: 502, headers: NO_STORE_HEADERS })
  }
}
