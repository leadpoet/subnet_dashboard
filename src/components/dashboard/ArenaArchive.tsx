'use client'

import { Fragment, Suspense, lazy, createContext, useCallback, useContext, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, ChevronUp } from 'lucide-react'
import * as Popover from '@radix-ui/react-popover'
import * as Select from '@radix-ui/react-select'
import { ErrorBoundary } from '@/components/shared/ErrorBoundary'
import { RetryButton } from '@/components/shared/RetryButton'
import { useVisiblePolling } from '@/lib/hooks/useVisiblePolling'
import {
  COMPANY_CHECK_LABELS,
  COMPANY_CHECK_STATUS_LABELS,
  type CompetitionCompanyDiagnostic,
  competitionEvaluationFailureCauses,
  competitionEvaluationFailureGuidance,
  competitionSubmissionEvaluationNotice,
  competitionSubmissionStatusLabel,
  competitionRoundOptions,
  competitionChampionHistory,
  competitionRoundOutcome,
  competitionSubmissionPromotionGap,
  compareCompetitionSubmissions,
  formatCompetitionScorePrecise,
  normalizeCompetitionCurrentRound,
  competitionSubmissionMiner,
  type CompetitionScoreHistoryPoint,
  type CompetitionRewardSeat,
  type CompetitionRewardSeatReduction,
  type CompetitionRewardSeats,
  competitionRewardSeatReductions,
  formatCompetitionScore,
  formatRewardSeatShare,
  currentChampionRound,
  latestChampionScore,
  benchmarkMatchesRound,
  normalizeCompetitionBenchmark,
  normalizeCompetitionCode,
  normalizeCompetitionResults,
  normalizeCompetitionSnapshot,
  normalizeCompetitionHistory,
  normalizeCompetitionRewardSeats,
  type CompetitionHistoryPage,
  normalizeCompetitionSubmissions,
  normalizeValidatorNames,
  isCompetitionReviewExcluded,
  type CompetitionBenchmark,
  type CompetitionCode,
  type CompetitionIcp,
  type CompetitionRoundSummary,
  type CompetitionScoringAttribution,
  type CompetitionSnapshot,
  type CompetitionSubmission,
  type CompetitionSubmissionResults,
} from '@/lib/research-lab-competition'

type ReleaseState = 'idle' | 'loading' | 'available' | 'gated' | 'error'
const ScoreHistoryPlot = lazy(() => import('./ScoreHistoryPlot'))
const ValidatorNamesContext = createContext<Record<string, string>>({})
const utcDateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'UTC',
})
const utcTimeFormatter = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
})
const utcDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
})
const historyDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
})

export function ArenaArchive({ active = true }: { active?: boolean } = {}) {
  const [historyOpen, setHistoryOpen] = useState(false)
  const [selectedRoundId, setSelectedRoundId] = useState<string | null>(null)
  const [competition, setCompetition] = useState<CompetitionSnapshot | null>(null)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null)
  const [validatorNames, setValidatorNames] = useState<Record<string, string>>({})
  const refreshValidatorNames = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetchJson('/api/metagraph/names', signal)
      if (!signal.aborted) setValidatorNames(normalizeValidatorNames(response))
    } catch {
      if (!signal.aborted) setValidatorNames({})
    }
  }, [])
  useVisiblePolling(refreshValidatorNames, 300_000, { enabled: active })
  const [rewardStatus, setRewardStatus] = useState<{
    current: ReturnType<typeof normalizeCompetitionCurrentRound>
    seats: CompetitionRewardSeats | null
  } | null>(null)
  const [rewardRefreshFailed, setRewardRefreshFailed] = useState(false)
  const refreshRewardSeats = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetchJson('/api/research-lab/current', signal)
      if (signal.aborted) return
      const current = normalizeCompetitionCurrentRound(response)
      const seats = normalizeCompetitionRewardSeats(response)
      if (!current.championRetired && !current.openRoundId && !current.kingHotkey && !seats) {
        throw new Error('Reward status unavailable')
      }
      setRewardStatus({ current, seats })
      setRewardRefreshFailed(false)
    } catch {
      if (!signal.aborted) setRewardRefreshFailed(true)
    }
  }, [])
  const retryRewards = useVisiblePolling(refreshRewardSeats, 300_000, { enabled: active })

  const fetchData = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetchJson('/api/research-lab/competition', signal)
      if (signal.aborted) return
      const normalized = normalizeCompetitionSnapshot(response)
      if (!normalized) throw new Error('Invalid competition snapshot')
      setCompetition(normalized)
      setSelectedRoundId((current) => current && competitionRoundOptions(normalized).some((round) => round.roundId === current) ? current : null)
      setRefreshFailed(false)
      setLastUpdatedAt(Date.now())
    } catch {
      if (!signal.aborted) setRefreshFailed(true)
    }
  }, [])

  const retryRounds = useVisiblePolling(fetchData, 60_000, { enabled: active && !historyOpen })

  const roundOptions = !historyOpen && competition ? competitionRoundOptions(competition) : []
  const selectedRound = roundOptions.find((round) => round.roundId === selectedRoundId) ?? roundOptions[0] ?? null
  const currentRound = rewardStatus?.current
  const championRetired = currentRound?.championRetired === true
  return (
    <ValidatorNamesContext.Provider value={validatorNames}><div className="w-full pb-12">
      <CompetitionHeader historyOpen={historyOpen} onHistory={() => setHistoryOpen((open) => !open)} />
      {rewardRefreshFailed && rewardStatus && (championRetired || (!historyOpen && selectedRound)) && (
        <p role="status" className="mb-4 text-sm text-[var(--muted)]">
          Couldn’t refresh. Last known reward status is shown below.
          <RetryButton retry={retryRewards}>Retry rewards</RetryButton>
        </p>
      )}
      {championRetired && <RewardSeats seats={null} championRetired />}
      {historyOpen ? <CompetitionHistory active={active} /> : !competition ? (
        refreshFailed ? (
          <Unavailable>
            Competition data is temporarily unavailable. This page will retry automatically.
            <RetryButton retry={retryRounds}>Retry rounds</RetryButton>
          </Unavailable>
        ) : <ArchiveLoading />
      ) : selectedRound ? <>
        {currentRound && <ChampionSummary round={currentChampionRound(competition)} history={competitionChampionHistory(competition)} active={active}
          kingHotkey={currentRound.kingHotkey} championRetired={championRetired} />}
        {!rewardStatus && rewardRefreshFailed && (
          <Unavailable>
            Reward status is temporarily unavailable. This page will retry automatically.
            <RetryButton retry={retryRewards}>Retry rewards</RetryButton>
          </Unavailable>
        )}
        {rewardStatus && !championRetired && <>
          <RoundBrief open={competition.openRound} latest={competition.latestCompletedRound}
            replacementCutoff={currentRound?.openRoundId === competition.openRound?.roundId ? currentRound?.replacementCutoff ?? null : null} />
          <RewardSeats seats={rewardStatus.seats} />
        </>}
        <div className="mt-6 max-w-sm">
          <span className={filterLabelClass}>Competition round</span>
          <CompetitionSelect label="Competition round" value={selectedRound.roundId} options={roundOptions.map((round) => ({ value: round.roundId, label: `${round.evaluationDate ? formatUtcDate(round.evaluationDate) : round.roundId} · ${roundStatusLabel(round.status).replace(' in progress', '')}` }))} onChange={setSelectedRoundId} />
        </div>
        <RoundSummary round={selectedRound} />
        <RoundWorkspace key={selectedRound.roundId} round={selectedRound} active={active} />
      </> : <p className="border-b border-[var(--line)] py-12 text-[14px] text-[var(--muted)]">No production competition round is available.</p>}
      {!historyOpen && refreshFailed && competition && (
        <p role="status" className="mt-5 text-[12px] text-[var(--muted)]">
          Couldn’t refresh.{lastUpdatedAt ? ` Showing data from ${formatUtcTime(lastUpdatedAt)}.` : ' Showing the last update.'}
          <RetryButton retry={retryRounds}>Retry rounds</RetryButton>
        </p>
      )}
    </div></ValidatorNamesContext.Provider>
  )
}

function ArchiveLoading() {
  return <div aria-busy="true" aria-label="Loading competition">
    <section aria-label="Champion history" className="grid min-w-0 gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-12 md:p-8">
      <div className="flex flex-col justify-center"><h2 className="text-[14px] text-[var(--muted)]">Champion history</h2><div className="mt-4 h-[88px] w-48 shimmer rounded-md" /><div className="mt-5 h-4 w-56 shimmer rounded" /><div className="mt-2 h-3 w-36 shimmer rounded" /></div>
      <div className="hidden md:block"><div className="text-[14px] text-[var(--platinum)]">Champion score by day <span className="text-[12px] text-[var(--muted-2)]">/100</span></div><div className="mt-3 h-[180px] shimmer rounded-md" /><div className="mt-2 h-3 w-36 shimmer rounded" /></div>
    </section>
    <div className="mt-6 min-h-[254px] shimmer rounded-xl sm:min-h-[134px]" />
    <section className="mt-8 border-y border-[var(--line)] py-5"><div className="grid gap-5 sm:grid-cols-[1fr_2fr]"><div className="h-12 w-32 shimmer rounded" /><div className="grid grid-cols-2 gap-5"><div className="h-12 shimmer rounded" /><div className="h-12 shimmer rounded" /></div></div><div className="mt-5 h-4 w-24 shimmer rounded" /></section>
    <section className="pt-10"><h2 className="font-display text-[20px] text-[var(--platinum)]">Submissions</h2><div className="my-5 h-10 shimmer rounded-md" /><SubmissionRowsLoading /></section>
  </div>
}

function SubmissionRowsLoading() {
  return <div aria-label="Loading submissions" role="status" className="overflow-hidden rounded-lg border border-[var(--line)]"><div className="h-10 bg-[var(--surface)]" />{[0, 1, 2, 3, 4].map((row) => <div key={row} className="grid grid-cols-[2fr_2fr_1fr] gap-5 border-t border-[var(--line)] px-4 py-4"><div className="h-4 shimmer rounded" /><div className="h-4 shimmer rounded" /><div className="h-4 shimmer rounded" /></div>)}</div>
}

function Unavailable({ children }: { children: ReactNode }) {
  return <p role="status" className="border-b border-[var(--line)] py-10 text-[14px] leading-relaxed text-[var(--muted)]">{children}</p>
}

function CompetitionHeader({ historyOpen, onHistory }: { historyOpen: boolean; onHistory: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 py-5 md:gap-5 md:py-9">
      <div>
        <h1 className="font-display text-[28px] font-medium tracking-[-0.04em] text-[var(--white)] md:text-[36px]">{historyOpen ? 'Competition history' : 'Arena archive'}</h1>
        <p className="mt-2 text-[14px] text-[var(--muted)]">Past submissions, benchmarks and results from the Subnet 71 agent competition.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onHistory} aria-pressed={historyOpen} className={secondaryButtonClass}>{historyOpen ? 'Back to rounds' : 'Browse history'}</button>
        <a href="https://github.com/leadpoet/champion_model" target="_blank" rel="noreferrer" className={secondaryButtonClass}>Champion repository</a>
      </div>
    </div>
  )
}

function ChampionSummary({ round, history = [], active = true, kingHotkey = null, championRetired = false }: { round: CompetitionRoundSummary | null; history?: CompetitionScoreHistoryPoint[]; active?: boolean; kingHotkey?: string | null; championRetired?: boolean }) {
  const championLabel = championRetired ? 'Last Arena champion' : 'Current champion'
  const champion = round?.champion
  // The crowning round can age out of the public window while its champion still reigns.
  const latest = round ? latestChampionScore(round, history) : kingHotkey ? history.filter((point) => point.championHotkey === kingHotkey).at(-1) ?? null : null
  const [historyExpanded, setHistoryExpanded] = useState(false)
  const historyId = useId()
  const [desktopHistory, setDesktopHistory] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)')
    const update = () => setDesktopHistory(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return (
    <section aria-label={championLabel} className="grid min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-12 md:p-8">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 md:flex md:flex-col md:items-start md:justify-center md:gap-0">
        <h2 className="text-[14px] text-[var(--muted)]">{championLabel}</h2>
        <div className="font-display text-[48px] font-medium leading-none tracking-[-0.06em] text-[var(--white)] md:mt-4 md:text-[88px]">
          {formatCompetitionScore(latest?.score ?? champion?.finalScore ?? null)}<span className="ml-2 text-[20px] tracking-normal text-[var(--muted)] md:ml-3">/100</span>
        </div>
        {round && champion ? <div className="col-span-2 space-y-1.5 text-[12px] text-[var(--muted)] md:mt-5">
          {latest && !latest.newChampion ? <p>Latest score · {formatUtcDate(latest.evaluationDate)}</p> : <p>Winning score · crowned {formatUtcDate(round.evaluationDate)}</p>}
          <p className="font-mono text-[12px]" title={champion.minerHotkey}><CopyableHotkey hotkey={champion.minerHotkey} /></p>
          {latest && !latest.newChampion ? <p>Crowned {formatUtcDate(round.evaluationDate)} · winning score {formatCompetitionScore(champion.finalScore)}</p> : null}
          {champion.finalScore === null && !latest ? <p>Champion score unavailable.</p> : null}
        </div> : kingHotkey ? <div className="col-span-2 space-y-1.5 text-[12px] text-[var(--muted)] md:mt-5">{latest ? <p>Latest score · {formatUtcDate(latest.evaluationDate)}</p> : null}<p className="font-mono text-[12px]" title={kingHotkey}><CopyableHotkey hotkey={kingHotkey} /></p></div> : <p className="col-span-2 text-[12px] text-[var(--muted)] md:mt-5">No promoted champion in published history.</p>}
      </div>
      <button type="button" aria-expanded={historyExpanded} aria-controls={historyId} onClick={() => setHistoryExpanded((expanded) => !expanded)} className="mt-4 flex min-h-11 w-full items-center justify-between border-t border-[var(--line)] pt-3 text-[14px] text-[var(--platinum)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 md:hidden">
        <span>{historyExpanded ? 'Hide score history' : 'Show score history'}</span><ChevronDown aria-hidden className={`h-4 w-4 transition-transform ${historyExpanded ? 'rotate-180' : ''}`} />
      </button>
      <div id={historyId} className={`${historyExpanded ? 'block pt-4' : 'hidden'} min-w-0 md:block md:pt-0`}>{active && (desktopHistory || historyExpanded) ? <ChampionScoreHistory points={history} /> : null}</div>
    </section>
  )
}

function RoundBrief({ open, latest, replacementCutoff }: { open: CompetitionRoundSummary | null; latest: CompetitionRoundSummary | null; replacementCutoff: string | null }) {
  const cutoff = open?.submissionCutoff ?? null
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!cutoff) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [cutoff])
  // Only a defending champion's hold needs the best challenger score.
  const latestRoundId = latest?.status === 'published' && !latest.champion && latest.baseline?.finalScore != null
    ? latest.roundId : null
  const [latestSubmissions, setLatestSubmissions] = useState<{ roundId: string; submissions: CompetitionSubmission[] } | null>(null)
  useEffect(() => {
    if (!latestRoundId) return
    let current = true
    fetchRoundSubmissions(latestRoundId)
      .then((submissions) => {
        if (current && submissions) setLatestSubmissions({ roundId: latestRoundId, submissions })
      })
      .catch(() => {})
    return () => { current = false }
  }, [latestRoundId])
  const outcome = latest ? competitionRoundOutcome(latest, latestSubmissions?.roundId === latest.roundId ? latestSubmissions.submissions : null) : null
  const remaining = cutoff ? Date.parse(cutoff) - now : Number.NaN
  if (!cutoff && !outcome) return null
  return <dl className="mt-6 grid gap-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:grid-cols-2 sm:gap-8 md:px-8 md:py-5">
    {open && cutoff && Number.isFinite(remaining) ? <RoundDetail label="Submissions close" note={<>{formatUtc(cutoff)}{replacementCutoff ? ` · replacements until ${formatUtcTime(Date.parse(replacementCutoff))}` : ''}<span className="mt-1 block">To win, beat the defending champion by {formatCompetitionScore(open.promotionMargin)} on the same ICPs</span></>}>{remaining > 0 ? `In ${formatRemaining(remaining)}` : 'Closed'}</RoundDetail> : null}
    {latest && outcome ? <RoundDetail label={`Latest result · ${formatUtcDate(latest.evaluationDate)}`} note={outcome.detail}>{outcome.label}</RoundDetail> : null}
  </dl>
}

function formatRemaining(milliseconds: number): string {
  const minutes = Math.ceil(milliseconds / 60_000)
  const hours = Math.floor(minutes / 60)
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

// Policy order is largest seat first: that stays the phone and screen-reader order, and desktop centers it.
const REWARD_SEAT_PODIUM = ['md:order-2 md:border-[var(--line-2)] md:py-6', 'md:order-1 md:mt-4', 'md:order-3 md:mt-4']

function RewardSeats({ seats, championRetired = false }: { seats: CompetitionRewardSeats | null; championRetired?: boolean }) {
  if (championRetired) return (
    <section aria-label="Collection rewards" className="mb-6 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 md:p-6">
      <h2 className="text-[15px] font-medium text-[var(--platinum)]">Collection rewards</h2>
      <p className="mt-2 text-[14px] leading-relaxed text-[var(--muted)]">Champion allocation is 0%. Verified sandbox runs earn a target based on their settled cost. Unallocated emissions go to the designated burn hotkey.</p>
    </section>
  )
  return (
    <section aria-label="Reward seats" className="mt-6">
      <h2 className="text-[14px] text-[var(--muted)]">Reward seats</h2>
      {seats === null ? <p role="status" className="mt-3 text-[12px] text-[var(--muted)]">Reward seats are temporarily unavailable. This section will retry automatically.</p> : <>
        <ul className="mt-3 grid min-w-0 gap-3 md:grid-cols-3">
          {seats.seats.map((seat, index) => <RewardSeatCard key={seat.minimumImprovement} seat={seat} podiumClass={REWARD_SEAT_PODIUM[index]} />)}
        </ul>
        <p className="mt-3 text-[12px] leading-relaxed text-[var(--muted-2)]">A new champion takes only the seats its improvement clears, so a larger seat can stay with an earlier winner. {rewardSeatsNote(seats)}</p>
      </>}
    </section>
  )
}

function rewardSeatsNote(seats: CompetitionRewardSeats): string {
  if (seats.seats.some((seat) => competitionRewardSeatReductions(seat).length)) return 'A struck-through share is the seat’s full amount. Hover or tap the current share to see each reduction.'
  return seats.fundingFactorKnown ? '' : 'Shares are shown before any halving for a champion’s failed provider keys.'
}

function RewardSeatCard({ seat, podiumClass }: { seat: CompetitionRewardSeat; podiumClass: string }) {
  const holder = seat.holder
  const wonOn = holder?.roundId.match(/\d{4}-\d{2}-\d{2}$/)?.[0] ?? null
  return (
    <li className={`min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 ${podiumClass}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-[14px] text-[var(--platinum)]">+{seat.minimumImprovement} or more</h3>
        <RewardSeatShare seat={seat} />
      </div>
      {holder ? <div className="mt-3 space-y-1.5 text-[12px] text-[var(--muted)]">
        <p className="font-mono text-[var(--platinum)]" title={holder.minerHotkey}><CopyableHotkey hotkey={holder.minerHotkey} /></p>
        <p>+{formatCompetitionScorePrecise(holder.improvement)} · {formatCompetitionScorePrecise(holder.winnerScore)} vs {formatCompetitionScorePrecise(holder.baselineScore)}{wonOn ? ` · ${formatUtcDate(wonOn)}` : ''}</p>
        <p>{rewardSeatDecayLabel(seat)}</p>
      </div> : <p className="mt-3 text-[12px] text-[var(--muted)]">Open. No winner holds this seat, so its share is burned.</p>}
    </li>
  )
}

function rewardSeatDecayLabel(seat: CompetitionRewardSeat): string {
  if (seat.currentSharePercent === null || seat.halvings === null || seat.epochsToNextHalving === null) return `Base share · current decay unavailable`
  const epochs = `${seat.epochsToNextHalving} ${seat.epochsToNextHalving === 1 ? 'epoch' : 'epochs'}`
  return competitionRewardSeatReductions(seat).length ? `Next halving in ${epochs}` : `Full share · next halving in ${epochs}`
}

const REWARD_REDUCTION_LABEL = { weekly: 'Weekly decay', funding: 'Keys out' } as const

function RewardSeatShare({ seat }: { seat: CompetitionRewardSeat }) {
  const reductions = competitionRewardSeatReductions(seat)
  const emissions = <span className="ml-1 font-sans text-[12px] text-[var(--muted)]">of emissions</span>
  const shareClass = 'whitespace-nowrap font-mono text-[14px] text-[var(--white)]'
  if (!reductions.length) return <p className={shareClass}>{formatRewardSeatShare(seat.currentSharePercent ?? seat.baseSharePercent)}{emissions}</p>
  // Weekly decay is routine, so the struck-through share and the breakdown carry it. Failed keys stay visible.
  const funding = reductions.find((reduction) => reduction.kind === 'funding')
  return (
    <div className="ml-auto text-right">
      <p className={shareClass}>
        <s className="text-[var(--muted)]"><span className="sr-only">Full share </span>{formatRewardSeatShare(seat.baseSharePercent)}</s>{' '}
        <RewardShareBreakdown seat={seat} reductions={reductions} />{emissions}
      </p>
      {funding ? <p className="mt-0.5 text-[12px] text-[var(--muted)]">{`${REWARD_REDUCTION_LABEL.funding} ÷${funding.divisor}`}</p> : null}
    </div>
  )
}

/** Opens on hover or keyboard focus for the number itself; a tap toggles it, since touch has no hover. */
function RewardShareBreakdown({ seat, reductions }: { seat: CompetitionRewardSeat; reductions: CompetitionRewardSeatReduction[] }) {
  const [open, setOpen] = useState(false)
  const hovering = useRef(false)
  const hover = (next: boolean) => (event: ReactPointerEvent) => {
    if (event.pointerType !== 'mouse') return
    hovering.current = next
    setOpen(next)
  }
  const actual = formatRewardSeatShare(reductions[reductions.length - 1].sharePercent)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        onPointerEnter={hover(true)}
        onPointerLeave={hover(false)}
        onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setOpen(true) }}
        onBlur={() => setOpen(false)}
        onClick={(event) => { if (hovering.current) event.preventDefault() }}
        aria-label={`${actual} now. See why this share is reduced`}
        className="cursor-help rounded-sm underline decoration-[var(--muted)] decoration-dotted underline-offset-4"
      >{actual}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={16}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="pointer-events-none z-50 w-72 max-w-[calc(100vw-32px)] space-y-3 rounded-md border border-[var(--line-3)] bg-[var(--surface)] p-3 text-[12px] leading-relaxed text-[var(--muted)] shadow-lg"
        >
          <RewardShareStep label="Full seat share" share={seat.baseSharePercent} />
          {reductions.map((reduction) => <RewardShareStep key={reduction.kind} label={`${REWARD_REDUCTION_LABEL[reduction.kind]} ÷${reduction.divisor}`} share={reduction.sharePercent}>{rewardReductionReason(reduction, seat)}</RewardShareStep>)}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function RewardShareStep({ label, share, children }: { label: string; share: number; children?: ReactNode }) {
  return (
    <div>
      <p className="flex items-baseline justify-between gap-3 text-[var(--platinum)]"><span>{label}</span><span className="font-mono">{formatRewardSeatShare(share)}</span></p>
      {children ? <p className="mt-1">{children}</p> : null}
    </div>
  )
}

function rewardReductionReason(reduction: CompetitionRewardSeatReduction, seat: CompetitionRewardSeat): string {
  if (reduction.kind === 'funding') return 'One of the champion’s own provider keys kept failing during its daily rerun, so the organizer’s account paid instead. Its share stays halved until a rerun finishes on its own keys or it wins a new round.'
  const halvings = seat.halvings ?? 0
  return `A seat halves every ${seat.epochsPerHalving} epochs, about a week, while the same model holds it. This one has halved ${halvings} ${halvings === 1 ? 'time' : 'times'}.`
}

function RoundSummary({ round }: { round: CompetitionRoundSummary }) {
  const baselineScore = round.baseline?.finalScore ?? null
  const evaluationComplete = round.status === 'published'
  return (
    <section aria-label="Selected round" className="mt-6 md:mt-8 border-y border-[var(--line)]">
      <div className="grid gap-3 py-4 sm:grid-cols-[1fr_2fr] sm:gap-8 sm:py-5">
        <div>
          <div className="text-[12px] text-[var(--muted)]">Round status</div>
          <div className="mt-2 flex items-center gap-2 text-[14px] text-[var(--platinum)]"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--white)]" />{roundStatusLabel(round.status)}</div>
        </div>
        <CompetitionSchedule round={round} />
      </div>
      <details className="group border-t border-[var(--line)]">
        <summary className="flex cursor-pointer list-none items-center justify-between py-3 text-[12px] text-[var(--muted)] transition-colors hover:text-[var(--white)] [&::-webkit-details-marker]:hidden">Round details<ChevronDown aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" /></summary>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 pb-5 pt-1 sm:grid-cols-[calc((100%-2rem)/3+1rem)_minmax(0,1fr)_minmax(0,1fr)]">
          <RoundDetail label="Defending champion score" note={baselineScore === null ? null : evaluationComplete ? (round.publishedAt ? `Published ${formatUtc(round.publishedAt)}` : 'Published result') : round.status === 'scored' ? 'Final result pending' : 'Round still in progress'}>{baselineScore === null ? 'Awaiting score' : formatCompetitionScore(baselineScore)}</RoundDetail>
          {round.champion ? <RoundDetail label="Champion" note={<>{championMetricDetail(round, round.champion.finalScore)}{round.promotionStatus === 'superseded' ? <> This round’s champion was not promoted because a newer evaluation day was published.</> : null}</>}><span className="font-mono">{shortId(round.champion.minerHotkey)}</span></RoundDetail>
            : round.cancelReason ? <RoundDetail label="Promotion" note={humanize(round.cancelReason)}>No champion was published</RoundDetail>
              : <RoundDetail label="Promotion" note={evaluationComplete ? 'No new champion was published' : null}>{evaluationComplete ? (round.promotionStatus ?? 'not_required') === 'not_required' && baselineScore !== null ? 'Champion held' : humanize(round.promotionStatus ?? 'not required') : 'Pending'}</RoundDetail>}
          <RoundDetail label="Promotion margin">+{formatCompetitionScore(round.promotionMargin)} points</RoundDetail>
          {round.submissionCutoff ? <RoundDetail label="Submissions close">{formatUtc(round.submissionCutoff)}</RoundDetail> : null}
          {round.publicAt ? <RoundDetail label="ICPs publish">{formatUtc(round.publicAt)}</RoundDetail> : null}
          <RoundDetail label="Round" note={`${round.benchmarkIcpCount} ICPs`}><span className="font-mono text-[12px]">{round.roundId}</span></RoundDetail>
        </dl>
      </details>
    </section>
  )
}

function RoundDetail({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-[12px] text-[var(--muted)]">{label}</dt><dd className="mt-1.5 text-[14px] text-[var(--platinum)]">{children}{note ? <span className="mt-1 block text-[12px] leading-relaxed text-[var(--muted)]">{note}</span> : null}</dd></div>
}

function ChampionScoreHistory({ points }: { points: CompetitionScoreHistoryPoint[] }) {
  return <div className="min-w-0" role="region" aria-label="Champion score by day">
    <h3 className="text-[14px] text-[var(--platinum)]">Champion score by day <span className="text-[12px] text-[var(--muted-2)]">/100</span></h3>
    {points.length ? <>
      <div className="mt-3 h-[180px] w-full min-w-0">
        <ErrorBoundary label="Score history" fallback={() => <p role="alert">Chart unavailable. Reload to try again.</p>}>
          <Suspense fallback={<div role="status" className="shimmer h-full rounded-md"><span className="sr-only">Loading chart…</span></div>}>
            <ScoreHistoryPlot points={points} formatDate={formatHistoryDate} tooltip={<ScoreHistoryTooltip />} />
          </Suspense>
        </ErrorBoundary>
      </div>
      <p className="mt-2 text-[12px] text-[var(--muted)]">{points.length === 1 ? 'First published champion score' : `${formatHistoryDate(points[0].timestamp)} – ${formatHistoryDate(points[points.length - 1].timestamp)} · UTC`} · The champion’s score on each day’s ICPs.</p>
    </> : <div className="mt-3 flex h-[180px] items-center justify-center rounded-md border border-dashed border-[var(--line)] text-[12px] text-[var(--muted-2)]">No champion scores yet.</div>}
  </div>
}

function ScoreHistoryTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: CompetitionScoreHistoryPoint }> }) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  const detail = point.newChampion ? <div className="mt-1 font-mono text-[var(--muted)]">Defending champion {point.baselineScore === null ? 'Unavailable' : `${formatCompetitionScore(point.baselineScore)} /100`}</div>
    : point.challengerScore !== null ? <div className="mt-1 text-[var(--muted)]">Top challenger {formatCompetitionScore(point.challengerScore)} · {point.promotionStatus === 'pending' ? 'promotion pending' : 'not promoted'}</div>
      : point.championNotRerun ? <div className="mt-1 text-[var(--muted)]">A different defending champion ran this round</div>
        : <div className="mt-1 text-[var(--muted)]">Champion held the title</div>
  return <div className="rounded-md border border-[var(--line-3)] bg-[var(--surface)] px-3 py-2 text-[12px] shadow-lg"><div className="text-[var(--muted)]">Evaluation · {formatUtcDate(point.evaluationDate)}</div><div className="mt-1 font-mono text-[var(--platinum)]">{point.newChampion ? 'New champion' : point.championNotRerun ? 'Previous champion' : 'Champion'} {formatCompetitionScore(point.score)} /100</div><div className="mt-1 font-mono text-[var(--muted)]" title={point.championHotkey ?? undefined}>{point.championHotkey ? shortId(point.championHotkey) : 'Miner unavailable'}</div>{detail}</div>
}

function formatHistoryDate(value: number): string {
  return historyDateFormatter.format(new Date(value))
}

function CompetitionSchedule({ round }: { round: CompetitionRoundSummary }) {
  if (!round.icpSetDate && !round.evaluationDate && !round.publicAt) return null
  const submissionDate = utcCalendarDate(round.submissionOpen) ?? round.icpSetDate
  return <div className="grid grid-cols-2 gap-4">
    <div><div className="text-[12px] text-[var(--muted)]">Submission day</div><div className="mt-2 text-[14px] text-[var(--platinum)]">{formatUtcDate(submissionDate)}</div></div>
    <div><div className="text-[12px] text-[var(--muted)]">Evaluation day</div><div className="mt-2 text-[14px] text-[var(--platinum)]">{formatUtcDate(round.evaluationDate)}</div></div>
  </div>
}

function RoundWorkspace({ round, active, initialSubmissionId = null, inspectionOnly = false }: { round: CompetitionRoundSummary; active: boolean; initialSubmissionId?: string | null; inspectionOnly?: boolean }) {
  // Summary polling returns a new object each time. Depend on the validation
  // fields so an unchanged round does not restart detail polling or results.
  const { roundId, icpSetDate, publicAt, benchmarkIcpCount } = round
  // Null means no successful response for this round; [] is a real empty result.
  const [submissionSnapshot, setSubmissions] = useState<CompetitionSubmission[] | null>(null)
  const submissions = submissionSnapshot ?? []
  const [lastBenchmark, setBenchmark] = useState<CompetitionBenchmark | null>(null)
  const benchmark = lastBenchmark && benchmarkMatchesRound(lastBenchmark, round) ? lastBenchmark : null
  const [benchmarkState, setBenchmarkState] = useState<ReleaseState>('loading')
  const [query, setQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string | null>(initialSubmissionId)
  const [expanded, setExpanded] = useState(inspectionOnly)
  const [roundError, setRoundError] = useState<string | null>(null)
  const roundLoading = submissionSnapshot === null && roundError === null
  const [results, setResults] = useState<CompetitionSubmissionResults | null>(null)
  const [resultsState, setResultsState] = useState<ReleaseState>('idle')
  const [source, setSource] = useState<CompetitionCode | 'idle' | 'loading' | 'gated' | 'error'>('idle')
  const [selectedFile, setSelectedFile] = useState<string | null>(null)
  const selectedSubmissionIdRef = useRef(initialSubmissionId)
  const selectSubmission = useCallback((submissionId: string | null) => {
    if (selectedSubmissionIdRef.current === submissionId) return
    selectedSubmissionIdRef.current = submissionId
    setSelectedSubmissionId(submissionId)
    setResults(null)
    setResultsState(submissionId ? 'loading' : 'idle')
    setSource('idle')
    setSelectedFile(null)
  }, [])

  useEffect(() => {
    setExpanded(inspectionOnly)
    setPage(0)
    setRoundError(null)
    setBenchmark(null)
    setBenchmarkState('loading')
    setSubmissions(null)
    selectSubmission(initialSubmissionId)
  }, [roundId, selectSubmission, initialSubmissionId, inspectionOnly])

  const refreshRound = useCallback(async (signal: AbortSignal) => {
    try {
      // RoundBrief can share this download. Ignore obsolete results only for this consumer.
      const next = await fetchRoundSubmissions(roundId)
      if (signal.aborted) return
      if (next) {
        setSubmissions(next)
        setRoundError(null)
      } else {
        setSubmissions(null)
        setRoundError('Latest submission refresh did not return public data.')
      }
    } catch (requestError) {
      if (signal.aborted) return
      setRoundError(`Latest submission refresh failed: ${errorMessage(requestError, 'request failed')}`)
    }
  }, [roundId])

  const retrySubmissions = useVisiblePolling(refreshRound, 60_000, { enabled: active })

  // The table needs only submissions. Fetch the benchmark and evaluation when
  // opened, so slow detail reads cannot hold up the main view or its refresh.
  const refreshBenchmark = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetchReleasedJson(`/api/research-lab/rounds/${encodeURIComponent(roundId)}/benchmark`, signal)
      if (signal.aborted) return
      if (response.state === 'gated') {
        setBenchmark(null)
        setBenchmarkState('gated')
        return
      }
      const next = normalizeCompetitionBenchmark(response.body, { roundId, icpSetDate, publicAt, benchmarkIcpCount })
      if (next) setBenchmark(next)
      setBenchmarkState(next ? 'available' : 'error')
    } catch {
      if (!signal.aborted) setBenchmarkState('error')
    }
  }, [roundId, icpSetDate, publicAt, benchmarkIcpCount])

  const filtered = inspectionOnly ? [] : filterSubmissions(submissions, query, statusFilter, round)
  const pageCount = Math.max(1, Math.ceil(filtered.length / 15))
  const currentPage = Math.min(page, pageCount - 1)
  const visibleSubmissions = inspectionOnly ? submissions : filtered.slice(currentPage * 15, (currentPage + 1) * 15)
  const selectedSubmission = visibleSubmissions.find((submission) => submission.submissionId === selectedSubmissionId) ?? null
  const inspectionOpen = expanded && selectedSubmission !== null
  useVisiblePolling(refreshBenchmark, 60_000, { enabled: active && inspectionOpen })

  const reviewExcluded = selectedSubmission ? isCompetitionReviewExcluded(selectedSubmission) : false

  // A failed table poll retains its snapshot. Keep the matching result request
  // alive until a new snapshot arrives or the user closes this evaluation.
  const resultId = selectedSubmission && !reviewExcluded ? selectedSubmission.submissionId : null
  useEffect(() => {
    if (!inspectionOpen || !resultId) return
    const requestedRoundId = roundId
    const requestedSubmissionId = resultId
    const controller = new AbortController()
    setResultsState((current) => current === 'available' ? current : 'loading')
    fetchReleasedJson(`/api/research-lab/rounds/${encodeURIComponent(requestedRoundId)}/results/${encodeURIComponent(requestedSubmissionId)}`, controller.signal).then((response) => {
      if (controller.signal.aborted) return
      if (response.state !== 'available') { setResults(null); setResultsState(response.state); return }
      const normalized = normalizeCompetitionResults(response.body, { roundId, benchmarkIcpCount })
      if (
        selectedSubmissionIdRef.current !== requestedSubmissionId
        || normalized?.roundId !== requestedRoundId
        || normalized.submissionId !== requestedSubmissionId
      ) {
        setResults(null); setResultsState('error'); return
      }
      setResults(normalized); setResultsState('available')
    }).catch(() => {
      if (controller.signal.aborted) return
      setResults(null)
      setResultsState('error')
    })
    return () => controller.abort()
  }, [inspectionOpen, resultId, roundId, benchmarkIcpCount, submissionSnapshot])

  // Filtering can hide a row without changing its release. Only the full
  // submission snapshot can tell us that an open preview is no longer public.
  const releasedId = selectedSubmissionId && submissions.some((row) =>
    row.submissionId === selectedSubmissionId && row.code.available
  ) ? selectedSubmissionId : null
  useEffect(() => {
    if (!releasedId) {
      setSource('idle')
      setSelectedFile(null)
      return
    }
    if (source !== 'loading') return
    const controller = new AbortController()
    fetchReleasedJson(`/api/research-lab/submissions/${encodeURIComponent(releasedId)}/code`, controller.signal).then((response) => {
      if (controller.signal.aborted) return
      if (response.state === 'gated') {
        setSource('gated')
        return
      }
      const next = normalizeCompetitionCode(response.body)
      setSource(next?.submissionId === releasedId ? next : 'error')
    }).catch(() => {
      if (!controller.signal.aborted) setSource('error')
    })
    return () => controller.abort()
  }, [releasedId, source])

  const requestCode = () => setSource('loading')
  const code = typeof source === 'object' && source.submissionId === releasedId ? source : null
  const codeState = !releasedId ? 'idle' : typeof source === 'string' ? source : 'available'
  const selectedCodeFile = code?.files.find((file) => file.path === selectedFile) ?? code?.files[0] ?? null

  const selectedMiner = selectedSubmission ? competitionSubmissionMiner(selectedSubmission, round) : null
  const retry = roundError && <RetryButton retry={retrySubmissions}>Retry submissions</RetryButton>
  const inspection = inspectionOpen ? <div className="p-4 sm:p-6" aria-label="Submission evaluation">
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-[14px] text-[var(--white)]">Agent evaluation</h3><p className="mt-1 text-[12px] text-[var(--muted)]">{formatUtcDate(round.evaluationDate)}</p><p className="mt-2 break-all font-mono text-[12px] text-[var(--muted-2)]">Submission · {selectedSubmission.submissionId}</p><p className="mt-1 break-all font-mono text-[12px] text-[var(--muted-2)]">{selectedMiner ? `Miner hotkey · ${selectedMiner}` : 'Run by organizer'}</p></div><button type="button" onClick={() => { setExpanded(false); document.getElementById(`evaluation-toggle-${selectedSubmission.submissionId}`)?.focus() }} className={`${inspectionOnly ? 'hidden' : ''} ${secondaryButtonClass}`}>Close evaluation</button></div>
    <div className="mb-4 text-[12px] text-[var(--muted)]"><SubmissionStatus submission={selectedSubmission} round={round} /></div>
    <EvaluationRunSummary submission={selectedSubmission} />
    {inspectionOnly && roundError && <InlineNotice>Refresh unavailable. Last known submission shown.{retry}</InlineNotice>}
    {benchmark && benchmarkState === 'error' && <InlineNotice>Refresh unavailable. Last known benchmark shown.</InlineNotice>}
    <div className="grid min-w-0 grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(260px,0.5fr)]"><PublishedResults benchmark={benchmark} benchmarkState={benchmark ? 'available' : benchmarkState} results={results} resultsState={resultsState} round={round} submission={selectedSubmission} /><SourcePanel submission={selectedSubmission} cancelled={round.status === 'cancelled'} code={code} codeState={codeState} selectedFile={selectedCodeFile} onSelectFile={setSelectedFile} onRequest={() => void requestCode()} /></div>
  </div> : null
  if (inspectionOnly) {
    if (roundLoading) return <div className="p-5"><SubmissionRowsLoading /></div>
    return inspection ?? <InlineNotice>{roundError ?? 'Submission details are unavailable.'}{retry}</InlineNotice>
  }
  const hasFilters = query !== '' || statusFilter !== 'all'
  const countLabel = hasFilters
    ? (filtered.length === 1 ? 'match' : 'matches')
    : (filtered.length === 1 ? 'submission' : 'submissions')
  return <section className="pt-6 md:pt-10" aria-label="Current submissions">
    <div className="mb-5 flex items-end justify-between gap-4"><div><h2 className="font-display text-[20px] font-medium tracking-[-0.025em] text-[var(--platinum)]">Submissions</h2><p className="mt-1 text-[12px] text-[var(--muted-2)]">{formatUtcDate(round.evaluationDate)}</p></div><span className="font-mono text-[12px] text-[var(--muted)]">{submissionSnapshot === null ? roundLoading ? 'Loading…' : 'Unavailable' : `${submissions.length} total`}</span></div>
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
      <label className="min-w-0 flex-1"><span className={filterLabelClass}>Find your miner</span><input ref={searchInputRef} type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0) }} placeholder="Miner hotkey or submission" className={filterClass} /></label>
      <div className="sm:w-48"><span className={filterLabelClass}>Submission status</span><CompetitionSelect label="Submission status" value={statusFilter} onChange={(value) => { setStatusFilter(value); setPage(0) }} options={submissionStatusOptions} /></div>
      <button
        type="button"
        disabled={!hasFilters}
        onClick={() => { setQuery(''); setStatusFilter('all'); setPage(0); searchInputRef.current?.focus() }}
        className="h-11 shrink-0 self-end rounded-md px-3 text-[12px] text-[var(--muted)] transition-colors enabled:hover:bg-white/5 enabled:hover:text-[var(--white)] disabled:opacity-50"
      >Clear filters</button>
    </div>
    {roundError && <div className="mb-3">
      <InlineNotice>
        {submissionSnapshot === null ? 'Submissions are temporarily unavailable. Retrying automatically.' : `${roundError} Last known submissions are shown below.`}
        {retry}
      </InlineNotice>
    </div>}
    {roundLoading && <SubmissionRowsLoading />}
    {!roundLoading && submissionSnapshot && (filtered.length ? <>
      <SubmissionTable
        submissions={visibleSubmissions}
        round={round}
        selectedId={inspectionOpen ? selectedSubmissionId : null}
        expandedContent={inspection}
        onSelect={(id) => {
          selectSubmission(id)
          setExpanded(id !== selectedSubmissionId || !inspectionOpen)
        }}
      />
      <Pagination
        page={currentPage}
        hasNext={currentPage + 1 < pageCount}
        onPrevious={() => setPage(currentPage - 1)}
        onNext={() => setPage(currentPage + 1)}
        label={`${filtered.length} ${countLabel}`}
      />
    </> : <InlineNotice>{submissions.length ? 'No miners match these filters.' : 'No submissions are public for this round.'}</InlineNotice>)}
  </section>
}

// Stretch the native button over its row, preserving keyboard and table semantics.
const evaluationRowButtonClass = 'text-left after:absolute after:inset-0 after:cursor-pointer focus-visible:outline-none focus-visible:after:ring-1 focus-visible:after:ring-inset focus-visible:after:ring-[var(--platinum)]'

const secondaryButtonClass = 'min-h-11 inline-flex items-center justify-center rounded-md border border-[var(--line-2)] px-4 py-2.5 text-[12px] text-[var(--platinum)] transition-colors hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40'
const controlClass = 'h-11 w-full min-w-0 rounded-md border border-[var(--line-2)] bg-[var(--surface)] px-3 text-[var(--platinum)] placeholder:text-[var(--muted-2)] outline-none transition-colors hover:border-[var(--line-3)] focus-visible:border-[var(--platinum)] focus-visible:ring-1 focus-visible:ring-[var(--platinum)]'
const filterClass = `${controlClass} text-[16px] sm:text-[14px]`
const filterLabelClass = 'mb-2 block text-[12px] text-[var(--muted)]'

const submissionStatusOptions = [
  { value: 'all', label: 'All statuses' }, { value: 'evaluating', label: 'Evaluating' },
  { value: 'queued', label: 'Queued' }, { value: 'retrying', label: 'Retrying' },
  { value: 'failed', label: 'Failed' }, { value: 'review', label: 'Code review' },
  { value: 'rejected', label: 'Review rejected' }, { value: 'scored', label: 'Completed' },
]

function CompetitionSelect({ label, value, options, onChange, mono = false }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; mono?: boolean }) {
  return <Select.Root value={value} onValueChange={onChange}>
    <Select.Trigger aria-label={label} className={`${controlClass} flex items-center justify-between gap-3 text-left ${mono ? 'font-mono text-[12px]' : 'text-[14px]'}`}>
      <span className="min-w-0 truncate" title={options.find((option) => option.value === value)?.label}><Select.Value /></span>
      <Select.Icon asChild><ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-[var(--muted)]" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal><Select.Content position="popper" sideOffset={6} align="start" collisionPadding={16} className="dashboard-popover z-50 max-h-[min(320px,var(--radix-select-content-available-height))] w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-[var(--line-3)] shadow-xl">
      <Select.ScrollUpButton className="flex h-7 items-center justify-center text-[var(--muted)]"><ChevronUp aria-hidden className="h-4 w-4" /></Select.ScrollUpButton>
      <Select.Viewport className="p-1">{options.map((option) => <Select.Item key={option.value} value={option.value} className={`relative flex min-h-11 cursor-default items-center rounded-md py-2.5 pl-3 pr-9 text-[var(--platinum)] outline-none data-[highlighted]:bg-white/8 data-[state=checked]:text-[var(--white)] ${mono ? 'font-mono text-[12px]' : 'text-[14px]'}`}>
        <Select.ItemText className="min-w-0 flex-1"><span className={mono ? 'break-all' : 'break-words'}>{option.label}</span></Select.ItemText>
        <Select.ItemIndicator className="absolute right-3"><Check aria-hidden className="h-3.5 w-3.5" /></Select.ItemIndicator>
      </Select.Item>)}</Select.Viewport>
      <Select.ScrollDownButton className="flex h-7 items-center justify-center text-[var(--muted)]"><ChevronDown aria-hidden className="h-4 w-4" /></Select.ScrollDownButton>
    </Select.Content></Select.Portal>
  </Select.Root>
}

function filterSubmissions(submissions: CompetitionSubmission[], query: string, status: string, round: Pick<CompetitionRoundSummary, 'defendingChampion'> = { defendingChampion: null }) {
  const needle = query.trim().toLowerCase()
  return submissions.filter((submission) => {
    const miner = competitionSubmissionMiner(submission, round) ?? submission.minerHotkey
    if (needle && !`${miner} ${submission.submissionId}`.toLowerCase().includes(needle)) return false
    if (status === 'evaluating') return submission.evaluation?.state === 'evaluating'
    if (status === 'queued') return submission.evaluation?.state === 'queued' || ['accepted', 'queued'].includes(submission.status)
    if (status === 'retrying') return isSubmissionRetrying(submission)
    if (status === 'failed') return submission.evaluation?.state === 'failed' || ['scoring_failed', 'review_failed', 'review_rejected', 'provider_blocked', 'evaluation_incomplete'].includes(submission.status)
    if (status === 'rejected') return submission.status === 'review_rejected'
    if (status === 'review') return submission.status === 'review_failed' || ['pending', 'running', 'in_progress', 'error'].includes(submission.codeReview.status ?? '')
    if (status === 'scored') return submission.evaluation?.state === 'completed' || ['scored', 'champion'].includes(submission.status)
    return true
  }).sort(compareCompetitionSubmissions)
}

function isSubmissionRetrying(submission: CompetitionSubmission) {
  return ['scoring', 'queued', 'accepted'].includes(submission.status) && (submission.evaluation?.state === 'retrying'
    || (submission.evaluation?.counts?.retrying ?? 0) > 0
    || (submission.codeReview.status === 'error' && submission.codeReview.retryable === true))
}

function EvaluationRunSummary({ submission }: { submission: CompetitionSubmission }) {
  const evaluation = submission.evaluation
  const versions = evaluation?.codeVersions
  if (!evaluation && !['scoring', 'scoring_failed', 'scored', 'champion'].includes(submission.status)) return null
  return <details className="group mb-6 border-y border-[var(--line)]">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-[12px] text-[var(--muted)] [&::-webkit-details-marker]:hidden"><span>Evaluation run versions</span><ChevronDown aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" /></summary>
    <div className="space-y-3 pb-4 text-[12px] text-[var(--muted)]">{evaluation?.counts ? <p>Tasks · {evaluation.counts.queued} queued · {evaluation.counts.active} active · {evaluation.counts.completed} completed · {evaluation.counts.failed} failed · {evaluation.counts.retrying} retrying</p> : null}
      <p className="text-[var(--muted-2)]">Execution and scoring runs. Accepted scoring attribution below identifies the original judgments, including reused judgments.</p>
      {versions?.length ? <><CheckoutStateExplanation />{versions.map((version, index) => <div key={`${version.validatorHotkey}-${version.phase}-${version.commit}-${index}`}><p>{version.phase === 'executing' ? 'Execution' : 'Scoring'} · <ValidatorIdentity hotkey={version.validatorHotkey} full /></p><div className="mt-1 break-all"><ValidatorCodeVersion commit={version.commit} workingTree={version.workingTree} full /></div></div>)}</> : <p>Evaluation run versions were not recorded.</p>}
    </div>
  </details>
}

function Pagination({ page, hasNext, onPrevious, onNext, label, loadingPage }: {
  page: number
  hasNext: boolean
  onPrevious: () => void
  onNext: () => void
  label?: string
  loadingPage?: number
}) {
  const loading = loadingPage !== undefined
  return <nav aria-label="Submission pages" className="mt-4 flex items-center justify-between gap-3 text-[12px] leading-4 text-[var(--muted)]">
    <span aria-live="polite">
      {label && `${label} · `}
      {loading ? `Loading page ${loadingPage}…` : <>Page {page + 1}</>}
    </span>
    <div className="flex gap-2">
      <button type="button" disabled={loading || page === 0} onClick={onPrevious} className={secondaryButtonClass}>Previous</button>
      <button type="button" disabled={loading || !hasNext} onClick={onNext} className={secondaryButtonClass}>Next</button>
    </div>
  </nav>
}

type HistoryTarget = { day: string; hotkey: string; cursors: string[] }

function CompetitionHistory({ active }: { active: boolean }) {
  const [target, setTarget] = useState<HistoryTarget>({ day: '', hotkey: '', cursors: [] })

  return <section aria-label="Competition history" className="pb-8">
    <form
      className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end"
      onSubmit={(event) => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        setTarget({ day: String(fields.get('day') ?? ''), hotkey: String(fields.get('hotkey') ?? '').trim(), cursors: [] })
      }}
      onReset={(event) => {
        if (target.day || target.hotkey || target.cursors.length) setTarget({ day: '', hotkey: '', cursors: [] })
        event.currentTarget.querySelector('input')?.focus()
      }}
    >
      <label className="min-w-0 flex-1">
        <span className={filterLabelClass}>Miner hotkey</span>
        <input name="hotkey" type="search" maxLength={128} pattern="\s*[A-Za-z0-9]*\s*" placeholder="All miners" className={filterClass} />
      </label>
      <label>
        <span className={filterLabelClass}>Evaluation day</span>
        <input name="day" type="date" className={filterClass} />
      </label>
      <div className="flex gap-3">
        <button type="submit" className="h-11 flex-1 rounded-md bg-[var(--white)] px-5 text-[12px] font-medium text-black sm:flex-none">Search history</button>
        <button type="reset" className="h-11 rounded-md px-3 text-[12px] text-[var(--muted)]">Clear</button>
      </div>
    </form>
    <HistoryResults
      key={`${target.day}:${target.hotkey}`}
      active={active}
      target={target}
      onNavigate={(cursors) => setTarget({ ...target, cursors })}
    />
  </section>
}

// A new search gets a fresh poller. Within a search, keep the page number,
// navigation and rows together until a different page actually arrives.
function HistoryResults({ active, target, onNavigate }: {
  active: boolean
  target: HistoryTarget
  onNavigate: (cursors: string[]) => void
}) {
  const [result, setResult] = useState<{ target: HistoryTarget; data: CompetitionHistoryPage } | null>(null)
  const [failure, setFailure] = useState<{ target: HistoryTarget; message: string } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const history = result?.data
  const cursors = result?.target.cursors ?? []
  const error = failure?.target === target ? failure.message : null
  const loading = !error && result?.target !== target

  const refresh = useCallback(async (signal: AbortSignal) => {
    const query = new URLSearchParams({ hotkey: target.hotkey })
    const cursor = target.cursors.at(-1)
    if (cursor) query.set('cursor', cursor)
    if (target.day) query.set('day', target.day)
    try {
      const response = await fetchJson(`/api/research-lab/history?${query}`, signal)
      if (signal.aborted) return
      const data = normalizeCompetitionHistory(response)
      if (!data) throw new Error('History data is unavailable.')
      setResult({ target, data })
      setFailure(null)
    } catch (error) {
      if (!signal.aborted) setFailure({ target, message: errorMessage(error, 'History is temporarily unavailable.') })
    }
  }, [target])
  useVisiblePolling(refresh, 300_000, { enabled: active })

  return <>
    {error && <div role="status" className="mb-3"><InlineNotice>{error} {history && 'Showing the last available history.'} <button type="button" className="underline" onClick={() => onNavigate(target.cursors)}>Retry</button></InlineNotice></div>}
    {!history ? (loading ? <SubmissionRowsLoading /> : null) : history.entries.length ? (
      <div className="overflow-x-auto rounded-lg border border-[var(--line)]">
        <table className="w-full table-fixed text-left">
          <thead className="bg-[var(--surface)] text-[12px] text-[var(--muted)]">
            <tr>
              <th className="w-[45%] px-4 py-3 font-normal sm:w-1/2" scope="col">Miner</th>
              <th className="px-3 py-3 font-normal" scope="col">Evaluation day</th>
              <th className="w-[20%] px-4 py-3 text-right font-normal" scope="col">Score</th>
            </tr>
          </thead>
          <tbody>{history.entries.map(({ round, submission }) => {
            const key = `${round.roundId}:${submission.submissionId}`
            const miner = competitionSubmissionMiner(submission, round)
            const expanded = selected === key
            const excluded = submission.status === 'provider_blocked' || submission.status === 'evaluation_incomplete'
            return <Fragment key={key}>
              <tr className={`relative cursor-pointer border-t border-[var(--line)] transition-colors ${expanded ? 'bg-white/[0.045]' : 'hover:bg-white/[0.025]'}`}>
                <td className="px-4 py-3">
                  <button type="button" aria-expanded={expanded} aria-controls={`evaluation-${key}`}
                    onClick={() => setSelected(expanded ? null : key)} className={evaluationRowButtonClass} title={miner ?? undefined}>
                    <span className="block break-words font-mono text-[12px] text-[var(--platinum)]">{miner ? shortId(miner) : 'Defending champion'}</span>
                    <span className="mt-1 block text-[12px] text-[var(--muted)]">
                      {submission.isBaseline && (miner ? 'Defending champion · ' : 'Run by organizer · ')}
                      {submission.isChampion && !submission.isBaseline && 'Champion · '}
                      {excluded && <>{competitionSubmissionStatusLabel(submission, round)} · </>}
                      {expanded ? 'Close evaluation' : 'View evaluation'}
                    </span>
                  </button>
                </td>
                <td className="px-3 py-3 text-[12px] text-[var(--muted)]">{formatUtcDate(round.evaluationDate)}</td>
                <td className="px-4 py-3 text-right font-mono text-[14px] text-[var(--platinum)]">{formatCompetitionScore(submission.finalScore)}</td>
              </tr>
              {expanded && <tr id={`evaluation-${key}`}>
                <td colSpan={3} className="border-t border-[var(--line)] bg-[var(--surface)]">
                  <RoundWorkspace round={round} active={active} initialSubmissionId={submission.submissionId} inspectionOnly />
                </td>
              </tr>}
            </Fragment>
          })}</tbody>
        </table>
      </div>
    ) : <InlineNotice>{history.nextCursor ? 'No matches on this page. Continue to earlier rounds or filter by day.' : 'No published submissions match these filters.'}</InlineNotice>}
    <Pagination
      page={cursors.length}
      hasNext={Boolean(history?.nextCursor)}
      loadingPage={loading ? target.cursors.length + 1 : undefined}
      onPrevious={() => { setSelected(null); onNavigate(cursors.slice(0, -1)) }}
      onNext={() => {
        if (!history?.nextCursor) return
        setSelected(null)
        onNavigate([...cursors, history.nextCursor])
      }}
    />
  </>
}

function SubmissionTable({ submissions, round, selectedId, onSelect, expandedContent }: { submissions: CompetitionSubmission[]; round: CompetitionRoundSummary; selectedId: string | null; onSelect: (submissionId: string) => void; expandedContent?: ReactNode }) {
  const provisional = !['open', 'published', 'cancelled'].includes(round.status)
  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--line)]">
      <table className="w-full table-fixed border-collapse text-left">
        <thead className="sticky top-0 z-10 bg-[var(--surface)] text-[12px] text-[var(--muted)]">
          <tr><th scope="col" className="w-[65%] px-4 py-3 font-normal sm:w-[28%]">Submission</th><th scope="col" className="hidden w-[24%] px-4 py-3 font-normal sm:table-cell">Miner</th><th scope="col" className="hidden w-[30%] px-3 py-3 font-normal sm:table-cell">Status</th><th scope="col" className="w-[35%] px-4 py-3 text-right font-normal sm:w-[18%]">{provisional ? 'Provisional score' : 'Score'}</th></tr>
        </thead>
        <tbody>{submissions.map((submission) => {
          const selected = submission.submissionId === selectedId
          const miner = competitionSubmissionMiner(submission, round)
          return <Fragment key={submission.submissionId}><tr className={`relative cursor-pointer border-t border-[var(--line)] transition-colors ${selected ? 'bg-white/[0.045]' : 'hover:bg-white/[0.02]'}`}>
            <td className="p-0">
              <button id={`evaluation-toggle-${submission.submissionId}`} type="button" onClick={() => onSelect(submission.submissionId)} className={`w-full px-4 py-4 ${evaluationRowButtonClass}`} aria-expanded={selected} aria-controls={`submission-${submission.submissionId}`} title={submission.submissionId}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-mono text-[12px] text-[var(--platinum)]">{shortId(submission.submissionId)}</span>{submission.isBaseline ? <span className="text-[12px] text-[var(--muted)]">Defending champion</span> : null}</span>
                <span className="mt-1 block font-mono text-[12px] text-[var(--muted)] sm:hidden" title={miner ?? undefined}>{miner ? shortId(miner) : 'Run by organizer'}</span>
                <span className="mt-2 flex items-center gap-1 text-[12px] text-[var(--platinum)]">{submission.status === 'review_rejected' ? selected ? 'Close review' : 'View review' : selected ? 'Close evaluation' : 'View evaluation'}<ChevronRight aria-hidden className={`h-3.5 w-3.5 transition-transform ${selected ? 'rotate-90' : ''}`} /></span>
              </button>
              <div className="px-4 pb-4 text-[14px] leading-relaxed text-[var(--muted)] sm:hidden"><SubmissionStatus submission={submission} round={round} /></div>
            </td>
            <td className="hidden break-words px-4 py-4 font-mono text-[12px] text-[var(--muted)] sm:table-cell" title={miner ?? undefined}>{miner ? <CopyableHotkey hotkey={miner} /> : 'Run by organizer'}</td>
            <td className="hidden px-3 py-4 text-[14px] leading-relaxed text-[var(--muted)] sm:table-cell"><SubmissionStatus submission={submission} round={round} /></td>
            <td className="px-4 py-4 text-right align-top font-mono text-[14px] text-[var(--platinum)] sm:align-middle">{formatCompetitionScore(submission.finalScore)}</td>
          </tr>{selected && expandedContent ? <tr id={`submission-${submission.submissionId}`}><td colSpan={4} className="border-t border-[var(--line)] bg-[var(--surface)]">{expandedContent}</td></tr> : null}</Fragment>
        })}</tbody>
      </table>
    </div>
  )
}

function ValidatorIdentity({ hotkey, full = false }: { hotkey: string; full?: boolean }) {
  const names = useContext(ValidatorNamesContext)
  const name = Object.hasOwn(names, hotkey) ? names[hotkey] : null
  return <span title={hotkey} className="break-words">{name ?? (full ? 'Validator' : shortId(hotkey))}{name && !full ? <span className="font-mono"> · {shortId(hotkey)}</span> : null}{full ? <span className="mt-1 block break-all font-mono text-[12px] text-[var(--muted-2)]">{hotkey}</span> : null}</span>
}

function SubmissionStatus({ submission, round }: { submission: CompetitionSubmission; round: CompetitionRoundSummary }) {
  const evaluating = submission.status === 'scoring' && submission.evaluation?.state === 'evaluating'
  const retrying = isSubmissionRetrying(submission) && submission.evaluation?.state === 'evaluating'
  const gap = competitionSubmissionPromotionGap(submission, round)
  return <div>{gap !== null ? <div className="text-[12px] text-[var(--muted)]">{formatCompetitionScorePrecise(gap)} short of promotion</div> : null}<span className={evaluating ? 'text-[var(--platinum)]' : ''}>{competitionSubmissionStatusLabel(submission, round)}</span>{retrying ? <span className="ml-1">· retrying tasks</span> : null}{evaluating ? <div className="mt-1 space-y-1 text-[12px] text-[var(--muted)]">{submission.evaluation?.validators.filter((validator, index, validators) => validators.findIndex((item) => item.hotkey === validator.hotkey && item.phase === validator.phase) === index).map(({ hotkey, phase }) => <div key={`${hotkey}-${phase}`}>{phase === 'scoring' ? 'Scoring' : 'Running'} · <ValidatorIdentity hotkey={hotkey} /></div>)}</div> : null}</div>
}

function ValidatorCodeVersion({ commit, workingTree, full = false }: { commit: string | null; workingTree: 'clean' | 'dirty' | 'unknown'; full?: boolean }) {
  const status = workingTree === 'dirty' ? 'Uncommitted files detected' : workingTree === 'clean' ? 'No uncommitted changes detected' : 'File state not recorded'
  return <span>{commit ? <a href={`https://github.com/leadpoet/leadpoet/commit/${commit}`} target="_blank" rel="noreferrer" className="relative z-10 font-mono text-[var(--platinum)] underline underline-offset-4" title={commit}>{full ? commit : commit.slice(0, 12)}</a> : 'Commit not recorded'}{commit ? ` · ${status}` : ''}</span>
}

function CheckoutStateExplanation() {
  return <p className="text-[12px] leading-relaxed text-[var(--muted-2)]">This file check was recorded when the validator started. The linked commit is the checkout’s base version (Git HEAD). Uncommitted files can include modified, staged, deleted, or untracked files; the record does not list them or show that scoring code changed. “File state not recorded” means the check was unavailable, not that files changed.</p>
}

function PublishedResults({ benchmark, benchmarkState, results, resultsState, round, submission }: { benchmark: CompetitionBenchmark | null; benchmarkState: ReleaseState; results: CompetitionSubmissionResults | null; resultsState: ReleaseState; round: CompetitionRoundSummary; submission: CompetitionSubmission }) {
  const evaluationNotice = competitionSubmissionEvaluationNotice(submission, round)
  const attributionSummary = <ScoringAttributionSummary attribution={results?.scoringAttribution ?? null} loading={resultsState === 'loading'} />
  if (isCompetitionReviewExcluded(submission)) return <ResultFrame><InlineNotice>{evaluationNotice}</InlineNotice>{benchmarkState === 'available' && benchmark ? <div className="mt-5"><IcpList title={`Public ICPs (${benchmark.benchmarkIcpCount})`} icpSetDate={benchmark.icpSetDate} icps={benchmark.icps} scores={new Map()} /></div> : null}</ResultFrame>
  if (round.status === 'cancelled' || results?.incomplete) return <ResultFrame><InlineNotice>This round was cancelled. Aggregate and per-ICP scores were not published.</InlineNotice>{benchmarkState === 'available' && benchmark ? <div className="mt-5"><IcpList title={`Public ICPs (${benchmark.benchmarkIcpCount})`} icpSetDate={benchmark.icpSetDate} icps={benchmark.icps} scores={new Map()} /></div> : null}</ResultFrame>
  if (benchmarkState === 'loading') return <ResultFrame>{attributionSummary}<div className="h-24 shimmer rounded-md" /></ResultFrame>
  if (benchmarkState === 'gated') return <ResultFrame>{attributionSummary}<InlineNotice>All {round.benchmarkIcpCount} ICPs become public{round.publicAt ? ` at ${formatUtc(round.publicAt)}` : ' at the scheduled release'}. Each model’s score appears when its evaluation is complete.</InlineNotice></ResultFrame>
  if (!benchmark || benchmarkState === 'error') return <ResultFrame>{attributionSummary}<InlineNotice>Published public-ICP details are temporarily unavailable.</InlineNotice></ResultFrame>
  if (evaluationNotice) return <PendingIcpResults benchmark={benchmark}>{evaluationNotice}</PendingIcpResults>
  const incompleteEvaluation = (submission.status === 'provider_blocked' || submission.status === 'evaluation_incomplete')
    && submission.finalScore === null && (results?.finalScore ?? null) === null
  if (submission.status === 'scoring_failed' || incompleteEvaluation || (submission.status === 'scoring' && submission.evaluation?.state === 'failed')) {
    const scores = round.status === 'published' && resultsState === 'available' && results?.publicIcpStatus === 'ready' && results.finalScore === null ? results.publicScores : undefined
    const causes = competitionEvaluationFailureCauses(submission)
    const guidance = competitionEvaluationFailureGuidance(submission)
    return <PendingIcpResults benchmark={benchmark} scores={scores}>{competitionSubmissionStatusLabel(submission, round)}. {scores?.size ? `${scores.size} of ${benchmark.benchmarkIcpCount} ICPs scored. ` : ''}No complete evaluation score is available.{causes.length > 1 ? <> Recorded causes: {causes.join('; ')}.</> : null}{guidance ? <> {guidance}</> : null}</PendingIcpResults>
  }
  if ((!submission.isBaseline || round.status !== 'published') && resultsState === 'error') return <PendingIcpResults benchmark={benchmark}>The ICPs are public. Published scores are temporarily unavailable.</PendingIcpResults>
  if ((!submission.isBaseline || round.status !== 'published') && resultsState === 'loading') return <PendingIcpResults benchmark={benchmark}>Loading this model’s score and diagnostics.</PendingIcpResults>
  if ((!submission.isBaseline || round.status !== 'published') && (resultsState === 'gated' || !results || results.publicIcpStatus !== 'ready')) return <PendingIcpResults benchmark={benchmark}>This model’s score and diagnostics appear when its evaluation and cost checks are complete.</PendingIcpResults>
  const scores = submission.isBaseline && round.status === 'published'
    ? new Map(benchmark.icps.flatMap((icp) => icp.baselineScore === null ? [] : [[icp.position, icp.baselineScore] as const]))
    : results?.publicScores ?? new Map<number, number>()
  return <ResultFrame><div className="mb-5 flex flex-wrap gap-5 font-mono text-[14px] text-[var(--platinum)]"><span>{round.status === 'published' ? 'Final score' : 'Provisional score'} {formatCompetitionScore(results?.finalScore ?? submission.finalScore)}</span><span>{submission.isBaseline ? `Defending champion${round.defendingChampion ? ` · ${shortId(round.defendingChampion.minerHotkey)}` : ''}` : shortId(submission.minerHotkey)}</span></div><ScoringAttributionSummary attribution={results?.scoringAttribution ?? null} /><IcpList title={`Public ICPs (${benchmark.benchmarkIcpCount})`} icpSetDate={benchmark.icpSetDate} icps={benchmark.icps} scores={scores} scoringAttribution={results?.scoringAttribution ?? null} companyDiagnostics={results?.companyDiagnostics ?? null} /></ResultFrame>
}

function ResultFrame({ children }: { children: ReactNode }) { return <div><h4 className="font-display text-[20px] font-medium text-[var(--platinum)]">Evaluation results</h4><div className="mt-4">{children}</div></div> }

function PendingIcpResults({ benchmark, children, scores = new Map<number, number>() }: { benchmark: CompetitionBenchmark; children: ReactNode; scores?: Map<number, number> }) { return <ResultFrame><InlineNotice>{children}</InlineNotice><div className="mt-5"><IcpList title={`Public ICPs (${benchmark.benchmarkIcpCount})`} icpSetDate={benchmark.icpSetDate} icps={benchmark.icps} scores={scores} /></div></ResultFrame> }

function ScoringAttributionSummary({ attribution, loading = false }: { attribution: CompetitionScoringAttribution | null; loading?: boolean }) {
  const names = useContext(ValidatorNamesContext)
  return <details className="group mb-5 border-y border-[var(--line)]">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-[12px] text-[var(--muted)] [&::-webkit-details-marker]:hidden">
      <span>Scored by <span className="ml-1 text-[var(--platinum)]">{loading ? 'Loading…' : attribution?.validators.length ? attribution.validators.map(({ hotkey }) => Object.hasOwn(names, hotkey) ? `${names[hotkey]} (${shortId(hotkey)})` : shortId(hotkey)).join(', ') : 'Unavailable'}</span></span>
      <ChevronDown aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
    </summary>
    <div className="space-y-3 pb-4">{attribution?.codeVersions?.length ? <CheckoutStateExplanation /> : null}{attribution?.validators.map((validator) => {
      const codeVersions = attribution.codeVersions?.filter((version) => version.validatorHotkey === validator.hotkey) ?? []
      const missingCommitCount = Math.max(0, validator.icpCount - new Set(codeVersions.flatMap((version) => version.icpPositions)).size)
      return <div key={validator.hotkey}>
      <div className="text-[12px] leading-relaxed text-[var(--platinum)]"><ValidatorIdentity hotkey={validator.hotkey} full /></div>
      <div className="mt-1 text-[12px] text-[var(--muted)]">{formatIcpCount(validator.icpCount)} · {validator.reusedIcpCount} reused</div>
      <div className="mt-3 space-y-1 text-[12px] text-[var(--muted)]">
        <p className="mb-2 text-[12px] text-[var(--muted-2)]">Validator code commits</p>
        {codeVersions.length ? codeVersions.map((version) => <p className="break-all" key={`${version.commit}-${version.workingTree}`}><ValidatorCodeVersion commit={version.commit} workingTree={version.workingTree} full /> · {formatIcpCount(version.icpPositions.length)}</p>) : <p>Commit not recorded for accepted judgments.</p>}
        {codeVersions.length > 0 && missingCommitCount > 0 ? <p>Commit not recorded for {formatIcpCount(missingCommitCount)}.</p> : null}
      </div>
    </div>})}
    {!loading && attribution ? <p className="text-[12px] text-[var(--muted)]">Unattributed ICPs {attribution.unattributedIcpCount}</p> : <p className="text-[12px] text-[var(--muted)]">{loading ? 'Loading validator attribution…' : 'Validator attribution is unavailable for this result.'}</p>}</div>
  </details>
}

function IcpList({ title, icpSetDate, icps, scores, scoringAttribution = null, companyDiagnostics = null }: { title: string; icpSetDate: string; icps: CompetitionIcp[]; scores: Map<number, number>; scoringAttribution?: CompetitionScoringAttribution | null; companyDiagnostics?: CompetitionCompanyDiagnostic[] | null }) {
  const attributionByPosition = new Map(scoringAttribution?.icps.map((item) => [item.icpPosition, item]))
  return <div><div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--muted)]"><span>{title}</span><span>ICP set · {formatUtcDate(icpSetDate)}</span></div><div className="overflow-hidden rounded-md border border-[var(--line)]">{icps.map((icp) => { const attribution = attributionByPosition.get(icp.position); return <details key={`${icp.position}-${icp.id}`} className="group border-b border-[var(--line)] last:border-b-0"><summary className="grid cursor-pointer list-none grid-cols-[36px_minmax(0,1fr)_52px_16px] items-center gap-2 px-3 py-3 focus:outline-none focus-visible:bg-[rgba(236,234,230,0.04)] [&::-webkit-details-marker]:hidden"><span className="font-mono text-[12px] text-[var(--muted-2)]">{String(icp.position + 1).padStart(2, '0')}</span><span className="truncate text-[12px] text-[var(--platinum)]">{icp.prompt}</span><span className="text-right font-mono text-[12px] text-[var(--white)]">{formatCompetitionScore(scores.get(icp.position) ?? null)}</span><ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-[var(--muted)] transition-transform group-open:rotate-180" /></summary><div className="border-t border-[var(--line)] bg-[var(--canvas)] px-4 py-4"><p className="mb-5 break-words text-[14px] leading-relaxed text-[var(--platinum)]">{icp.prompt}</p><dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2"><IcpDetail label="Industry" value={[icp.industry, icp.subIndustry].filter(Boolean).join(' · ')} /><IcpDetail label="Geography" value={icp.geography ?? icp.country} /><IcpDetail label="Company size" value={icp.employeeCount.join(', ')} /><IcpDetail label="Company stage" value={icp.companyStage} /><IcpDetail label="Product or service" value={icp.productService} /><IcpDetail label="Required attribute" value={icp.requiredAttribute} /><IcpDetail label={icp.intentCategory ? `Intent · ${humanize(icp.intentCategory)}` : 'Intent'} value={icp.intentSignal} wide /><IcpScoringAttribution attributionAvailable={scoringAttribution !== null} attribution={attribution} /></dl><CompanyDiagnostics rows={companyDiagnostics?.filter((row) => row.icpPosition === icp.position) ?? null} /></div></details> })}</div></div>
}

function IcpDetail({ label, value, wide = false }: { label: string; value: string | null; wide?: boolean }) { if (!value) return null; return <div className={wide ? 'sm:col-span-2' : ''}><dt className="text-[12px] text-[var(--muted)]">{label}</dt><dd className="mt-1.5 text-[14px] leading-relaxed text-[var(--muted)]">{value}</dd></div> }

function CompanyDiagnostics({ rows }: { rows: CompetitionCompanyDiagnostic[] | null }) {
  return <div className="mt-5 border-t border-[var(--line)] pt-4">
    <h5 className="text-[12px] text-[var(--platinum)]">Company checks</h5>
    <p className="mt-1 text-[12px] text-[var(--muted-2)]">Recorded evaluation results. Later checks can be skipped after an earlier failure.</p>
    {rows === null ? <p className="mt-2 text-[12px] text-[var(--muted)]">Company checks are unavailable.</p>
      : rows.length === 0 ? <p className="mt-2 text-[12px] text-[var(--muted)]">No company checks were recorded for this ICP.</p>
      : rows.map((row) => <details key={row.companyIndex} className="mt-3 rounded-md border border-[var(--line)] px-3 py-2">
        <summary className="cursor-pointer text-[12px] text-[var(--platinum)]">{row.companyName} · {row.qualified ? 'Qualified' : 'Not qualified'}{row.missingContact ? ' · Missing contact' : ''}{row.duplicateCompany ? ' · Duplicate company' : ''}</summary>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">{(Object.keys(COMPANY_CHECK_LABELS) as Array<keyof typeof COMPANY_CHECK_LABELS>).map((name) => {
          const status = row.checks[name]
          if (status === undefined) return null
          const reasons = row.checkReasons?.[name] ?? []
          return <div key={name} className="text-[12px]">
            <dt className="text-[var(--muted-2)]">{COMPANY_CHECK_LABELS[name]}</dt>
            <dd className="mt-1 text-[var(--muted)]"><span>{COMPANY_CHECK_STATUS_LABELS[status]}</span>
              {reasons.map((reason, index) => <p key={`${reason.code}-${index}`} className="mt-1 leading-relaxed">{reason.message}</p>)}
            </dd>
          </div>
        })}</dl>
        {row.contactFailure ? <p className="mt-2 text-[12px] text-[var(--muted)]">Contact check stopped at: {row.contactFailure}.</p> : null}
      </details>)}
  </div>
}

function IcpScoringAttribution({ attributionAvailable, attribution }: { attributionAvailable: boolean; attribution: CompetitionScoringAttribution['icps'][number] | undefined }) {
  const state = attributionAvailable ? attribution ? null : 'Not judged' : 'Unavailable'
  return <><div><dt className="text-[12px] text-[var(--muted)]">Scored by</dt><dd className="mt-1.5 text-[14px] leading-relaxed text-[var(--muted)]">{state ?? (attribution?.validatorHotkeys.length ? <span className="space-y-1">{attribution.validatorHotkeys.map((hotkey) => <span key={hotkey} className="block"><ValidatorIdentity hotkey={hotkey} full /></span>)}</span> : 'Unavailable')}</dd></div><IcpDetail label="Reused judgment" value={state ?? (attribution?.reusedJudgment ? 'Yes' : 'No')} /></>
}

function SourcePanel({ submission, cancelled, code, codeState, selectedFile, onSelectFile, onRequest }: { submission: CompetitionSubmission; cancelled: boolean; code: CompetitionCode | null; codeState: ReleaseState; selectedFile: CompetitionCode['files'][number] | null; onSelectFile: (path: string) => void; onRequest: () => void }) {
  if (isCompetitionReviewExcluded(submission)) return <div className="min-w-0"><h4 className="font-display text-[20px] font-medium text-[var(--platinum)]">Source code</h4><div className="mt-4"><InlineNotice>Source was not published because this submission was not evaluated.</InlineNotice></div></div>
  if (cancelled && !submission.code.available) return <div className="min-w-0"><h4 className="font-display text-[20px] font-medium text-[var(--platinum)]">Source code</h4><div className="mt-4"><InlineNotice>This round was cancelled. Source code was not published.</InlineNotice></div></div>
  const availableAt = submission.code.availableAt ? formatUtc(submission.code.availableAt) : null
  return <div className="min-w-0"><h4 className="font-display text-[20px] font-medium text-[var(--platinum)]">Source code</h4>
    {codeState === 'idle' ? <div className="mt-4"><button type="button" disabled={!submission.code.available} onClick={onRequest} className={secondaryButtonClass}>{submission.code.available ? 'View source' : 'Source locked'}</button>{!submission.code.available ? <p className="mt-2 font-mono text-[12px] text-[var(--muted-2)]">{availableAt ? `Available ${availableAt}` : 'Awaiting source release'}</p> : null}</div> : null}
    {codeState === 'loading' && <div className="mt-4 h-20 shimmer rounded-md" />}
    {(codeState === 'gated' || codeState === 'error') && <div className="mt-4">
      <InlineNotice>
        {codeState === 'gated' ? 'Source is not public yet. Release follows this round’s schedule.' : 'Released source is temporarily unavailable.'}
        {' '}<button type="button" onClick={onRequest} className={`mt-2 ${secondaryButtonClass}`}>Retry source</button>
      </InlineNotice>
    </div>}
    {codeState === 'available' && code ? <div className="mt-4 overflow-hidden rounded-md border border-[var(--line)]"><div className="border-b border-[var(--line)] bg-[var(--canvas)] p-3"><span className={filterLabelClass}>Source file</span>{code.files.length ? <CompetitionSelect label="Source file" value={selectedFile?.path ?? code.files[0].path} onChange={onSelectFile} options={code.files.map((file) => ({ value: file.path, label: file.path }))} mono /> : null}</div>{selectedFile ? <pre className="max-h-[420px] overflow-auto bg-[#070707] p-3 text-[12px] leading-[1.65] text-[var(--muted)]"><code>{selectedFile.content}</code></pre> : <p className="p-3 text-[12px] text-[var(--muted-2)]">No text files were released.</p>}{code.truncated ? <p className="border-t border-[var(--line)] px-3 py-2 text-[12px] text-[var(--muted-2)]">Some files are omitted from this preview.</p> : null}</div> : null}
  </div>
}

function InlineNotice({ children }: { children: ReactNode }) { return <p className="rounded-md border border-[var(--line)] bg-[var(--surface)] px-4 py-4 text-[12px] leading-relaxed text-[var(--muted)]">{children}</p> }

function formatIcpCount(count: number): string {
  return `${count} ICP${count === 1 ? '' : 's'}`
}

// The latest result and the selected round can need the same rows at once.
// Share only the pending read. The next poll must get a fresh snapshot.
const pendingSubmissions = new Map<string, Promise<CompetitionSubmission[] | null>>()

function fetchRoundSubmissions(roundId: string) {
  const pending = pendingSubmissions.get(roundId)
  if (pending) return pending

  const request = fetchReleasedJson(`/api/research-lab/rounds/${encodeURIComponent(roundId)}/submissions`)
    .then((submissionResponse) => submissionResponse.state === 'available'
      ? normalizeCompetitionSubmissions(submissionResponse.body)
      : null)
    .finally(() => pendingSubmissions.delete(roundId))
  pendingSubmissions.set(roundId, request)
  return request
}

async function fetchJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, cache: 'no-store', headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`Request failed (${response.status})`)
  return response.json()
}
async function fetchReleasedJson(url: string, signal?: AbortSignal): Promise<{ state: 'available'; body: unknown } | { state: 'gated'; body: null }> {
  const response = await fetch(url, { signal, cache: 'no-store', headers: { Accept: 'application/json' } })
  if (response.status === 403) return { state: 'gated', body: null }
  if (!response.ok) throw new Error(`Request failed (${response.status})`)
  return { state: 'available', body: await response.json() }
}
function championMetricDetail(round: CompetitionRoundSummary, championScore: number | null): string {
  if (round.promotionStatus === 'promoted') return `Promoted to champion · ${formatCompetitionScore(championScore)}`
  if (round.promotionStatus === 'pending') return `Promotion pending · ${formatCompetitionScore(championScore)}`
  if (round.promotionStatus === 'superseded') return `Superseded · ${formatCompetitionScore(championScore)}`
  return `${humanize(round.champion?.outcome ?? 'champion')} · ${formatCompetitionScore(championScore)}`
}
function roundStatusLabel(value: string): string {
  if (value === 'published') return 'Published result'
  if (value === 'cancelled') return 'Cancelled round'
  if (value === 'open') return 'Open for submissions'
  if (value === 'committed') return 'Preparing evaluation'
  if (['stage1', 'stage1_closed'].includes(value)) return 'Initial evaluation in progress'
  if (['stage1_scoring', 'stage1_judged'].includes(value)) return 'Initial scoring in progress'
  if (value === 'stage1_scored') return 'Preparing final evaluation'
  if (['stage2', 'stage2_closed'].includes(value)) return 'Final evaluation in progress'
  if (['stage2_scoring', 'stage2_judged'].includes(value)) return 'Final scoring in progress'
  if (value === 'scored') return 'Final result pending'
  return humanize(value)
}
function humanize(value: string): string { const normalized = value.trim().replaceAll('_', ' '); return normalized ? normalized[0].toUpperCase() + normalized.slice(1) : 'Unavailable' }
function shortId(value: string): string { return value.length > 18 ? `${value.slice(0, 9)}…${value.slice(-6)}` : value }
/** The short hotkey copies the full one. It sits above a row's stretched button so a copy does not open the row. */
function CopyableHotkey({ hotkey }: { hotkey: string }) {
  const [outcome, setOutcome] = useState<'copied' | 'failed' | null>(null)
  const resetTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(resetTimer.current), [])
  const short = shortId(hotkey)
  const copy = async () => {
    let next: 'copied' | 'failed' = 'copied'
    try { await navigator.clipboard.writeText(hotkey) } catch { next = 'failed' }
    setOutcome(next)
    window.clearTimeout(resetTimer.current)
    resetTimer.current = window.setTimeout(() => setOutcome(null), 1500)
  }
  const message = outcome === 'copied' ? 'Copied' : outcome === 'failed' ? 'Copy failed' : null
  return <button type="button" onClick={copy} title={hotkey} aria-label={message ?? `Copy hotkey ${short}`} className="relative z-10 inline-block rounded-sm text-left font-mono transition-colors hover:text-[var(--white)]"><span className={message ? 'invisible' : undefined}>{short}</span>{message ? <span className="absolute inset-0 whitespace-nowrap text-[var(--white)]">{message}</span> : null}</button>
}

function formatUtc(value: string): string { const date = new Date(value); return Number.isFinite(date.getTime()) ? `${utcDateTimeFormatter.format(date)} UTC` : value }
function formatUtcTime(value: number): string { return Number.isFinite(value) ? `${utcTimeFormatter.format(new Date(value))} UTC` : '' }
function formatUtcDate(value: string | null): string { if (!value) return 'Date unavailable'; const date = new Date(`${value}T00:00:00Z`); return Number.isFinite(date.getTime()) ? `${utcDateFormatter.format(date)}` : value }
function utcCalendarDate(value: string | null): string | null { if (!value) return null; const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null }
function errorMessage(value: unknown, fallback: string): string { return value instanceof Error ? value.message : fallback }
