import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import { dirname, join } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer, { act } from 'react-test-renderer'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT
const previousWindow = globalThis.window
globalThis.IS_REACT_ACT_ENVIRONMENT = true
// Next uses a React 18 concurrent root, including automatic async batching.
const rendererOptions = { unstable_isConcurrent: true }
let now = 0
let nextTimer = 0
let visibility = 'visible'
let respond
const calls = []
const timers = new Map()
const listeners = new Set()
const window = Object.assign(new EventTarget(), {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  setTimeout(callback, delay) {
    const id = ++nextTimer
    timers.set(id, { callback, at: now + delay })
    return id
  },
  clearTimeout(id) { timers.delete(id) },
  setInterval(callback, delay) {
    const id = ++nextTimer
    timers.set(id, { callback, at: now + delay, interval: delay })
    return id
  },
  clearInterval(id) { timers.delete(id) },
})
const document = {
  get visibilityState() { return visibility },
  addEventListener(type, listener) { assert.equal(type, 'visibilitychange'); listeners.add(listener) },
  removeEventListener(type, listener) { assert.equal(type, 'visibilitychange'); listeners.delete(listener) },
}
const clipboard = {}
const modules = new Map()
let chartLoads = 0
function load(path, extra = '') {
  if (modules.has(path)) return modules.get(path)
  const module = { exports: {} }
  vm.runInNewContext(ts.transpileModule(readFileSync(path, 'utf8') + extra, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    module, exports: module.exports, window, document, navigator: { clipboard }, Error, URLSearchParams, CustomEvent, AbortController,
    // The renderer passes the form's named fields as a record.
    FormData: URLSearchParams,
    require: (name) => {
      if (name === 'recharts') chartLoads++
      if (!name.startsWith('@/') && !name.startsWith('.')) return require(name)
      const file = name.startsWith('@/') ? 'src/' + name.slice(2) : join(dirname(path), name)
      if (file.endsWith('.json')) return { default: JSON.parse(readFileSync(file, 'utf8')) }
      return load(file + (existsSync(file + '.ts') ? '.ts' : '.tsx'))
    },
    fetch: async (url, options) => { calls.push(url); return respond(url, options) },
  })
  modules.set(path, module.exports)
  return module.exports
}
const { ArenaArchive, ChampionSummary, CopyableHotkey, IcpList, RoundWorkspace, CompetitionHistory, CompetitionSelect } = load('src/components/dashboard/ArenaArchive.tsx', '\nexport { ChampionSummary, CopyableHotkey, IcpList, RoundWorkspace, CompetitionHistory, CompetitionSelect };')
const { CollectionLab } = load('src/components/dashboard/CollectionLab.tsx')
const { DashboardClient } = load('src/components/dashboard/DashboardClient.tsx')
const homeHtml = renderToStaticMarkup(React.createElement(DashboardClient))
const faqHtml = renderToStaticMarkup(React.createElement(DashboardClient, { initialTab: 'faq' }))
assert.ok(homeHtml.includes('Collection status') && !homeHtml.includes('FAQPage'))
assert.ok(faqHtml.includes('Frequently asked questions') && faqHtml.includes('FAQPage'),
  'direct FAQ visits must include the answers and schema before hydration')
// Public links must target the answer inside a disclosure even before hydration.
const disclosures = faqHtml.match(/<details\b.*?<\/details>/gs)
for (const id of ['how-it-works', 'keys', 'spending', 'fulfillment', 'incentives']) {
  const row = disclosures.find((html) => html.includes(`id="faq-row-${id}"`))
  assert.ok(row?.split('</summary>')[1]?.includes(`id="${id}"`),
    `FAQ #${id} needs a native fragment target inside its answer`)
}
assert.ok(!faqHtml.includes('Collection status'), 'a direct FAQ visit must not first paint Collection')
for (const html of [homeHtml, faqHtml]) {
  assert.equal((html.match(/role="tab"/g) ?? []).length, 2)
  assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1)
}
const { AdminResearchLab } = load('src/app/admin/_components/AdminResearchLab.tsx')
const { normalizeCompetitionSnapshot } = load('src/lib/research-lab-competition.ts')
// Radix controls use window timers when cleaning up their keyboard state.
globalThis.window = window

async function advance(ms) {
  const end = now + ms
  while (true) {
    const next = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
    if (!next) break
    const [id, timer] = next
    now = timer.at
    if (timer.interval) timer.at += timer.interval
    else timers.delete(id)
    await act(async () => { timer.callback() })
  }
  now = end
}
async function setVisibility(value) {
  visibility = value
  await act(async () => { for (const listener of [...listeners]) listener() })
}
const count = (suffix) => calls.filter((url) => url.endsWith(suffix) || url.endsWith(`${suffix}?view=archive`)).length
const markup = () => JSON.stringify(renderer.toJSON())
function deferred() {
  let resolve
  const promise = new Promise((yes) => { resolve = yes })
  return { promise, resolve }
}
const round = {
  round_id: 'arena-2026-09-22', status: 'stage1', mode: 'live', network_name: 'finney', netuid: 71,
  benchmark_icp_count: 10, promotion_margin: 0.5,
  icp_set_date: '2026-09-21', public_at: '2026-09-22T00:00:00Z',
}
const snapshot = { mode: 'live', network_name: 'finney', netuid: 71, latest_round: round, rounds: [round] }
const baseline = { submission_id: 'baseline', miner_hotkey: '5Baseline', status: 'scoring', is_baseline: true, code: { available: false } }
const competitor = { submission_id: 'competitor', miner_hotkey: '5Competitor', status: 'scoring', evaluation: { state: 'queued', validators: [] }, code: { available: false } }
let benchmarkGated = true
const competitionPath = '/competition?view=archive'
const submissionsPath = '/submissions?view=archive'
const publicResponse = (url) => {
  if (url.endsWith('/metagraph/names')) return Response.json({ hotkeyToUid: { '5Validator': 0 }, names: { '5Validator': 'Subnet 71' } })
  if (url.endsWith(competitionPath)) return Response.json(snapshot)
  if (url.endsWith('/current')) return Response.json({ open_round: { round_id: round.round_id } })
  const roundId = url.match(/\/rounds\/([^/]+)/)?.[1]
  if (url.endsWith(submissionsPath)) return Response.json({ round_id: roundId, submissions: [baseline, competitor] })
  if (url.endsWith('/benchmark')) {
    if (benchmarkGated) return Response.json({ error: 'not released' }, { status: 403 })
    return Response.json({
      round_id: roundId, icp_set_date: round.icp_set_date, public_at: round.public_at,
      benchmark_icp_count: 10, public_icp_count: 10, private_icp_count: 0, disclosure_policy: 'cutoff_public_v1',
      icps: Array.from({ length: 10 }, (_, icp_position) => ({ icp_position, prompt: `Public ICP ${icp_position + 1}` })),
    })
  }
  if (url.includes('/results/')) return Response.json({
    round_id: roundId, submission_id: url.split('?')[0].split('/').at(-1), benchmark_icp_count: 10, public_icp_status: 'pending',
  })
  throw new Error(`Unexpected request: ${url}`)
}
let renderer
async function unmount() {
  await act(async () => { renderer?.unmount() })
  renderer = null
  assert.equal(timers.size, 0)
  assert.equal(listeners.size, 0)
  calls.length = 0
}

try {
  const { CopyKey } = load('src/app/admin/_components/AdminMetagraph.tsx', '\nexport { CopyKey };')
  for (const keyButton of [
    (value) => React.createElement(CopyableHotkey, { hotkey: value }),
    (value) => React.createElement(CopyKey, { value, label: 'coldkey' }),
  ]) {
    const key = '5FullKeyLongerThanTheDisplayedLabel'
    const button = () => renderer.root.findByType('button')
    const pending = deferred()
    const writes = []
    clipboard.writeText = (value) => { writes.push(value); return pending.promise }
    await act(async () => { renderer = TestRenderer.create(keyButton(key), rendererOptions) })
    await act(async () => { button().props.onClick() })
    assert.deepEqual(writes, [key])
    assert.match(markup(), /Copying…/)
    assert.equal(button().props.disabled, true)
    await act(async () => { renderer.update(keyButton('5DifferentKey')) })
    await act(async () => { pending.resolve() })
    assert.doesNotMatch(markup(), /Copied/, 'an old write must not confirm the replacement key')
    assert.equal(timers.size, 0, 'a removed key must not schedule feedback timers')
    clipboard.writeText = async () => { throw new Error('Denied') }
    await act(async () => { await button().props.onClick() })
    assert.match(markup(), /Copy failed/)
    clipboard.writeText = async () => {}
    await act(async () => { await button().props.onClick() })
    assert.match(markup(), /Copied/)
    await advance(1000)
    await act(async () => { await button().props.onClick() })
    await advance(500)
    assert.match(markup(), /Copied/, 'each write gets a full confirmation interval')
    await advance(1000)
    assert.doesNotMatch(markup(), /Copied|Copy failed/)
    await unmount()
  }

  const collection = { as_of: '2026-11-27T05:00:00Z', running_runs: 0, verified_runs: 14, paid_enrollment_open: true, champion_rewards_off: true }
  respond = () => new Response(null, { status: 503 })
  await act(async () => { renderer = TestRenderer.create(React.createElement(CollectionLab), rendererOptions) })
  assert.deepEqual(calls.slice().sort(), ['/api/collection/miners', '/api/collection/status'])
  assert.match(markup(), /Live status is temporarily unavailable/)
  assert.doesNotMatch(markup(), /Enroll as a miner/)
  assert.match(markup(), /1\.3× the settled OpenRouter cost.*verified complete run/i)
  assert.match(markup(), /Miner contributions/)
  assert.doesNotMatch(markup(), /Current champion|Reward seats|Submissions|"Idle"/)
  respond = () => Response.json(collection)
  await advance(60_000)
  assert.match(markup(), /"Idle"/)
  assert.match(markup(), /"Open"/)
  assert.match(markup(), /"Off"/)
  assert.match(markup(), /"14"/)
  respond = () => Response.json({ ...collection, run_counts_stale: true })
  await advance(60_000)
  assert.match(markup(), /Run counts delayed/)
  assert.doesNotMatch(markup(), /Updated /)
  respond = () => Response.json({ ...collection, run_counts_stale: 'false' })
  await advance(60_000)
  assert.match(markup(), /Refresh unavailable/)
  assert.match(markup(), /Run counts delayed/)
  respond = () => Response.json(collection)
  await advance(60_000)
  assert.doesNotMatch(markup(), /Run counts delayed/)
  respond = () => Response.json({ ...collection, running_runs: -1 })
  await advance(60_000)
  assert.match(markup(), /Last confirmed/)
  respond = () => Response.json({ ...collection, running_runs: 2, paid_enrollment_open: false })
  await advance(60_000)
  assert.match(markup(), /"2 running"/)
  assert.match(markup(), /"Closed"/)
  assert.doesNotMatch(markup(), /Last confirmed/)
  // A response finishing after the user leaves Collection must not replace confirmed counts.
  const lateStatus = deferred()
  let statusSignal
  respond = (url, { signal }) => {
    if (url.endsWith('/status')) {
      statusSignal = signal
      return lateStatus.promise
    }
    return Response.json({ miners: [], next: null })
  }
  await advance(60_000)
  await act(async () => { renderer.update(React.createElement(CollectionLab, { active: false })) })
  assert.equal(statusSignal?.aborted, true, 'leaving Collection cancels its status read')
  await act(async () => { lateStatus.resolve(Response.json({ ...collection, verified_runs: 999 })) })
  assert.match(markup(), /"14"/)
  assert.doesNotMatch(markup(), /"999"|Last confirmed/)
  const beforeFAQ = calls.length
  await advance(60_000)
  assert.equal(calls.length, beforeFAQ)
  respond = () => Response.json({ ...collection, verified_runs: 15 })
  await act(async () => { renderer.update(React.createElement(CollectionLab, { active: true })) })
  assert.match(markup(), /"15"/)
  await unmount()

  // The chart and table use the same confirmed epoch across pages. Lifetime quotes stay in USD.
  const keyA = '5' + 'A'.repeat(47)
  const keyB = '5' + 'B'.repeat(47)
  const record = { hotkey: keyA, joined_at: '2026-11-26T09:05:00Z', last_funded_at: '2026-11-27T03:11:00Z',
    funded_runs: 12, earned_quote_microusd: '58178', paid_alpha_rao: '111820693', payout_status: 'confirmed' }
  const payout = { status: 'confirmed', epoch: 26641, closed_at: '2026-11-27T03:23:00Z',
    shares: { [keyA]: 0.034189177771396025, [keyB]: 0.0037987484488270847 } }
  let feed = { miners: [record], next: keyA, latest_payout: payout }

  // A status retry must not reset the miner table or create a second poll timer.
  respond = url => url.endsWith('/miners') ? Response.json(feed) : new Response(null, { status: 503 })
  await act(async () => { renderer = TestRenderer.create(React.createElement(CollectionLab), rendererOptions) })
  const retryStatus = () => renderer.root.findAllByType('button').find(b => b.children.includes('Retry status'))
  assert.ok(retryStatus(), 'a failed status read needs an immediate retry')
  const savedRows = renderer.root.findByType('tbody').props.children
  const retryResponse = deferred()
  respond = () => retryResponse.promise
  await act(async () => { retryStatus().props.onClick() })
  assert.equal(count('/status'), 2)
  assert.equal(count('/miners'), 1)
  assert.match(markup(), /Retrying/)
  assert.ok(renderer.root.findAllByType('button').some(b => b.children.includes('Retrying…') && b.props.disabled))
  await act(async () => { retryResponse.resolve(Response.json(collection)) })
  assert.match(markup(), /"14"/)
  assert.doesNotMatch(markup(), /Live status is temporarily unavailable|Retrying/)
  assert.equal(renderer.root.findByType('tbody').props.children, savedRows)
  respond = url => Response.json(url.endsWith('/miners') ? feed : collection)
  await advance(60_000)
  assert.equal(count('/status'), 3)
  await unmount()

  respond = url => {
    if (url.endsWith('/status')) return Response.json(collection)
    if (url.endsWith('?after=' + keyA)) return Response.json({ miners: [{ ...record, hotkey: keyB, last_funded_at: null,
      funded_runs: 0, earned_quote_microusd: '0', paid_alpha_rao: '0' }], next: null, latest_payout: payout })
    return Response.json(feed)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(CollectionLab), rendererOptions) })
  const cellText = node => node.children.map(c => typeof c === 'string' ? c : cellText(c)).join('')
  const table = () => cellText(renderer.root.findByType('table'))
  assert.ok(table().includes(keyA) && table().includes('$0.058178') && table().includes('0.03419%'))
  const chart = () => cellText(renderer.root.findByType('figure'))
  assert.ok(chart().includes('26,641') && chart().includes('0.03419%') && chart().includes('0.003799%'))
  assert.doesNotMatch(markup(), /0\.111820693 α/)
  const bars = renderer.root.findByType('figure').findAll(n => n.type === 'span' && n.props.style?.width)
  assert.equal(bars.length, 2)
  assert.ok(Math.abs(parseFloat(bars[0].props.style.width) / parseFloat(bars[1].props.style.width)
    - payout.shares[keyA] / payout.shares[keyB]) < 1e-9, 'shares use a common zero-based scale')
  const pageButton = label => renderer.root.findAllByType('button').find(b => cellText(b) === label)
  const normalFeed = respond
  const slowFeed = deferred()
  let feedSignal
  respond = (url, options) => {
    if (!url.endsWith('/miners')) return normalFeed(url)
    feedSignal = options.signal
    return slowFeed.promise
  }
  await advance(60_000)
  await act(async () => { pageButton('Next').props.onClick() })
  assert.ok(table().includes(keyB), 'Next must not queue behind a background miner refresh')
  assert.equal(feedSignal?.aborted, true)
  await act(async () => { slowFeed.resolve(Response.json(feed)) })
  assert.ok(table().includes(keyB), 'an obsolete page cannot replace the current rows')
  respond = normalFeed
  assert.ok(table().includes(keyB) && !table().includes(keyA) && table().includes('No funded runs yet'))
  assert.ok(chart().includes('0.03419%'), 'all payout recipients share one graph across roster pages')
  const originalRespond = respond
  const slowPage = deferred()
  respond = url => url.endsWith('/miners') ? slowPage.promise : originalRespond(url)
  await act(async () => { pageButton('Previous').props.onClick() })
  assert.ok(table().includes(keyB) && pageButton('Previous').props.disabled)
  assert.match(cellText(renderer.root.findByType('nav')), /Page 2/)
  await act(async () => { slowPage.resolve(new Response(null, { status: 502 })) })
  assert.ok(table().includes(keyB) && pageButton('Retry'))
  respond = originalRespond
  await act(async () => { pageButton('Retry').props.onClick() })
  assert.ok(table().includes(keyA))
  assert.equal(pageButton('Retry'), undefined)

  // A background refresh is quiet. An explicit retry of the same page must acknowledge the click.
  const refresh = deferred()
  respond = url => url.endsWith('/miners') ? refresh.promise : Response.json({ ...collection, running_runs: 3 })
  const rows = renderer.root.findByType('tbody').props.children
  await advance(60_000)
  assert.match(markup(), /"3 running"/)
  assert.ok(renderer.root.findByType('tbody').props.children === rows, 'status refresh should leave miner rows alone')
  assert.equal(renderer.root.findByType('table').props['aria-busy'], false)
  await act(async () => { refresh.resolve(new Response(null, { status: 502 })) })
  assert.match(markup(), /Refresh unavailable/)
  const retry = deferred()
  respond = async url => {
    if (!url.endsWith('/miners')) return originalRespond(url)
    await retry.promise
    return Response.json(feed)
  }
  const beforeMinerRecovery = count('/miners')
  await advance(60_000)
  assert.equal(count('/miners'), beforeMinerRecovery + 1)
  await act(async () => { pageButton('Retry').props.onClick() })
  assert.equal(count('/miners'), beforeMinerRecovery + 1, 'Retry should join the current miner page request')
  assert.equal(renderer.root.findByType('table').props['aria-busy'], true, 'same-page retry must be busy')
  assert.ok(table().includes(keyA) && pageButton('Next').props.disabled)
  assert.match(cellText(renderer.root), /Loading page 1…/)
  await act(async () => { retry.resolve() })
  assert.equal(renderer.root.findByType('table').props['aria-busy'], false)
  assert.ok(!pageButton('Next').props.disabled && !pageButton('Retry'))
  respond = originalRespond
  feed = { miners: [{ ...record, payout_status: 'pending', paid_alpha_rao: '9007199254740993' }], next: null, latest_payout: payout }
  await advance(60_000)
  assert.ok(table().includes('0.03419%') && table().includes('Awaiting settlement'))
  feed = { miners: [{ ...record, payout_status: 'unavailable', paid_alpha_rao: null }], next: null, latest_payout: { status: 'unavailable' } }
  await advance(60_000)
  assert.ok(table().includes('Unavailable') && table().includes('$0.058178') && !table().includes('0 α'))
  assert.ok(!table().includes('Settlement history under review'))
  feed = { miners: [{ ...record, payout_status: 'unavailable', paid_alpha_rao: null,
    payout_reason: 'settlement_under_review' }], next: null, latest_payout: payout }
  await advance(60_000)
  assert.ok(table().includes('Settlement history under review'))
  assert.ok(table().includes('0.03419%') && !table().includes('0 α'))
  feed = { miners: [record], next: null, latest_payout: { status: 'none' } }
  await advance(60_000)
  assert.ok(table().includes('No payouts yet') && !table().includes('0%'))
  assert.equal(renderer.root.findAllByType('figure').length, 0)
  feed = { miners: [], next: null }
  await advance(60_000)
  assert.match(markup(), /No miner contributions on this page yet/)
  feed = { miners: null, next: null }
  await advance(60_000)
  assert.match(markup(), /Refresh unavailable/)
  await unmount()

  respond = publicResponse
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive, { active: false }), rendererOptions) })
  assert.match(markup(), /Past submissions, benchmarks and results/)
  assert.doesNotMatch(markup(), /Pilot runs.*no emissions/)
  assert.doesNotMatch(markup(), /Current champion|A new champion takes|Reward seats/)
  await unmount()

  respond = (url) => url.endsWith('/current') ? new Response(null, { status: 503 }) : publicResponse(url)
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.match(markup(), /Reward status is temporarily unavailable/)
  assert.doesNotMatch(markup(), /Current champion|A new champion takes/)
  respond = (url) => url.endsWith('/current') ? Response.json({}) : publicResponse(url)
  await advance(300_000)
  assert.match(markup(), /Reward status is temporarily unavailable/)
  assert.doesNotMatch(markup(), /Current champion|A new champion takes/)
  respond = (url) => url.endsWith('/current') ? Response.json({ reward_mode: 'fixed_collection_quotes' }) : publicResponse(url)
  await advance(300_000)
  assert.match(markup(), /Champion allocation is 0%/)
  assert.doesNotMatch(markup(), /Current champion|A new champion takes|Reward status is temporarily unavailable/)
  respond = (url) => url.endsWith('/current') ? new Response(null, { status: 503 }) : publicResponse(url)
  await advance(300_000)
  assert.match(markup(), /Champion allocation is 0%/)
  assert.match(markup(), /Last known reward status/)
  respond = publicResponse
  await advance(300_000)
  assert.doesNotMatch(markup(), /Last known reward status|Champion allocation is 0%/)
  await unmount()

  respond = publicResponse
  const normalizedRound = normalizeCompetitionSnapshot(snapshot).latestRound
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  assert.equal(calls.length, 1, 'initial table reads only submissions; collapsed details make no requests')
  await act(async () => { renderer.update(React.createElement(RoundWorkspace, { round: { ...normalizedRound }, active: true })) })
  assert.equal(calls.length, 1, 'an equivalent summary must not restart polling or re-fetch results')
  await advance(60_000)
  assert.equal(calls.length, 2, 'one interval refreshes only visible submissions')
  const minerSearch = renderer.root.findByProps({ type: 'search' })
  await act(async () => { renderer.root.findAllByType('button').find(button => button.props.title === 'competitor').props.onClick() })
  assert.equal(count('/results/competitor'), 1)
  assert.equal(count('/results/competitor?view=archive'), 1, 'opening an evaluation requests only its display data')
  await act(async () => { minerSearch.props.onChange({ target: { value: '5Baseline' } }) })
  assert.doesNotMatch(markup(), /Agent evaluation/)
  await advance(60_000)
  assert.equal(count(submissionsPath), 3)
  assert.equal(count('/benchmark'), 1, 'filtered-out rows must stop benchmark polling')
  assert.equal(count('/results/competitor'), 1, 'filtered-out rows must stop result polling')
  await act(async () => { minerSearch.props.onChange({ target: { value: '' } }) })
  assert.match(markup(), /Agent evaluation/)
  assert.equal(count('/results/competitor'), 2, 'the restored row refreshes immediately')
  await unmount()

  // Cancelled rounds can still have public submissions and a released benchmark.
  const cancelledRound = { ...normalizedRound, status: 'cancelled', evaluationDate: null }
  benchmarkGated = false
  respond = url => url.endsWith(submissionsPath)
    ? Response.json({ round_id: round.round_id, submissions: [{ ...competitor, status: 'cancelled' }] })
    : publicResponse(url)
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: cancelledRound, active: true }), rendererOptions) })
  await act(async () => { renderer.root.findByProps({ title: 'competitor' }).props.onClick() })
  await advance(60_000)
  assert.equal(count('/results/competitor'), 0, 'cancelled rounds never display result payloads')
  assert.match(markup(), /This round was cancelled/)
  assert.match(markup(), /Public ICP 1/)
  assert.doesNotMatch(markup(), /Date unavailable/)
  await act(async () => { renderer.update(React.createElement(RoundWorkspace, { round: normalizedRound, active: true })) })
  assert.equal(count('/results/competitor'), 1, 'result reads resume if the same round is no longer cancelled')
  await unmount()
  benchmarkGated = true

  // A wrong-round or malformed public response must not replace a last-good table.
  respond = publicResponse
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  assert.match(markup(), /5Competitor/)
  respond = (url) => url.endsWith(submissionsPath)
    ? Response.json({ error: 'Arena returned invalid public data.' }, { status: 502 })
    : publicResponse(url)
  await advance(60_000)
  assert.match(markup(), /5Competitor/)
  assert.match(markup(), /Last known submissions are shown below/)
  respond = (url) => url.endsWith(submissionsPath)
    ? Response.json({ error: 'Arena returned invalid public data.' }, { status: 502 })
    : publicResponse(url)
  await advance(60_000)
  assert.match(markup(), /5Competitor/)
  await unmount()
  respond = publicResponse

  // The organizer owns the baseline submission but is not the defending miner.
  for (const defender of [null, { submissionId: 'winner', minerHotkey: '5Defender' }]) {
    const defenderRound = { ...normalizedRound, defendingChampion: defender }
    await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, {
      round: defenderRound, active: true, initialSubmissionId: baseline.submission_id, inspectionOnly: true,
    }), rendererOptions) })
    const detail = () => renderer.root.findByProps({ 'aria-label': 'Submission evaluation' })
      .findAllByType('p').map((node) => node.children.filter((child) => typeof child === 'string').join('')).join('\n')
    assert.match(detail(), defender ? /Miner hotkey · 5Defender/ : /Run by organizer/)
    assert.doesNotMatch(detail(), /Miner hotkey · 5Baseline/, 'the submission organizer must not be named as the defending miner')
    await unmount()
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, {
    round: normalizedRound, active: true, initialSubmissionId: competitor.submission_id, inspectionOnly: true,
  }), rendererOptions) })
  assert.match(markup(), /Miner hotkey · [^]*5Competitor/, 'ordinary submissions keep their own miner identity')
  await unmount()

  // A failed initial submissions request is not evidence of an empty round.
  let submissionsStatus = 502
  let submissionRows = [baseline, competitor]
  respond = (url) => url.endsWith(submissionsPath)
    ? Response.json(submissionsStatus === 200 ? { round_id: round.round_id, submissions: submissionRows } : { error: 'unavailable' }, { status: submissionsStatus })
    : publicResponse(url)
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  assert.match(markup(), /Submissions are temporarily unavailable/)
  assert.match(markup(), /Retrying automatically/)
  assert.doesNotMatch(markup(), /0.*total|No submissions are public|Last known submissions/)
  await advance(60_000)
  assert.doesNotMatch(markup(), /0.*total|No submissions are public|Last known submissions/, 'repeated failures cannot establish a saved snapshot')
  submissionsStatus = 200
  await advance(60_000)
  assert.match(markup(), /5Competitor/)
  assert.doesNotMatch(markup(), /temporarily unavailable|Retrying automatically|Latest submission refresh failed/)
  submissionsStatus = 502
  await advance(60_000)
  assert.match(markup(), /5Competitor/, 'later failures preserve the successfully loaded rows')
  assert.match(markup(), /Last known submissions are shown below/)
  assert.doesNotMatch(markup(), /No submissions are public/)
  submissionsStatus = 200
  submissionRows = []
  await advance(60_000)
  assert.match(markup(), /0.*total/)
  assert.match(markup(), /No submissions are public for this round/)
  assert.doesNotMatch(markup(), /Latest submission refresh failed|Last known submissions|Retrying automatically/)
  await unmount()

  // A genuinely empty first response still shows the ordinary empty state.
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  assert.match(markup(), /0.*total/)
  assert.match(markup(), /No submissions are public for this round/)
  assert.doesNotMatch(markup(), /temporarily unavailable|Retrying automatically|Last known submissions/)
  await unmount()

  respond = (url) => {
    if (url.endsWith(submissionsPath)) throw new Error('network unavailable')
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  assert.match(markup(), /Submissions are temporarily unavailable/)
  assert.doesNotMatch(markup(), /0.*total|No submissions are public|Last known submissions/)
  await unmount()

  // Switch through the archive so the same keys that protect production rows are exercised.
  const nextRound = { ...round, round_id: 'arena-2026-09-23' }
  const twoRounds = { ...snapshot, rounds: [round, nextRound] }
  const roundSelect = () => renderer.root.findAllByType(CompetitionSelect).find((select) => select.props.label === 'Competition round')
  respond = (url) => {
    if (url.endsWith(competitionPath)) return Response.json(twoRounds)
    if (url.endsWith('/' + nextRound.round_id + submissionsPath)) return new Response(null, { status: 403 })
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.match(markup(), /5Competitor/)
  await act(async () => { renderer.root.findByProps({ type: 'search' }).props.onChange({ target: { value: '5Competitor' } }) })
  await act(async () => { roundSelect().props.onChange(nextRound.round_id) })
  assert.equal(roundSelect().props.value, nextRound.round_id)
  assert.equal(renderer.root.findByProps({ type: 'search' }).props.value, '', 'the new round starts without the previous filter')
  assert.match(markup(), /Submissions are temporarily unavailable/)
  assert.doesNotMatch(markup(), /5Competitor|0.*total|No submissions are public|Last known submissions/)
  await unmount()
  respond = publicResponse

  // Exercise the actual parent/child refresh cascade and saved visible output.
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.equal(calls.length, 4)
  assert.equal(count('/metagraph'), 0, 'the archive never downloads the full metagraph')
  assert.equal(count('/metagraph/names'), 1)
  assert.equal(count('/current'), 1)
  assert.match(markup(), /Queued for validation/)
  const historyToggle = () => renderer.root.findAllByType('button').find((button) => button.children.some((child) => typeof child !== 'string' && child.children.some((text) => text === 'Show score history' || text === 'Hide score history')))
  assert.equal(historyToggle().props['aria-expanded'], false)
  assert.equal(chartLoads, 0, 'a phone with collapsed history should not load the chart library')
  await act(async () => { historyToggle().props.onClick() })
  assert.equal(chartLoads, 0, 'an empty chart needs no plotting code')
  assert.equal(historyToggle().props['aria-expanded'], true, 'score history can expand without reloading the competition')
  assert.equal(calls.length, 4, 'opening score history reuses existing public scores')
  await act(async () => { historyToggle().props.onClick() })
  assert.equal(historyToggle().props['aria-expanded'], false)
  const inspectionToggle = () => renderer.root.findAllByType('button').find((button) => button.props.title === 'competitor')
  assert.equal(inspectionToggle().props['aria-expanded'], false, 'submission details start collapsed')
  competitor.evaluation = { state: 'evaluating', validators: [{ hotkey: '5Validator', phase: 'scoring' }] }
  await advance(60_000)
  assert.match(markup(), /Evaluating/)
  assert.doesNotMatch(markup(), /Evaluation activity|more active models|File state not recorded/)
  assert.match(markup(), /Subnet 71/)
  assert.equal(calls.length, 6, 'one public polling cycle makes only summary and submissions requests')
  assert.equal(count('/current'), 1, 'reward seats poll on the slower identity cadence')
  assert.equal(count('/metagraph/names'), 1, 'validator identity polling is shared and less frequent than progress polling')
  assert.equal(count('/results/baseline'), 0)
  assert.equal(calls.some((url) => url.endsWith('/code')), false, 'source remains on demand')
  await act(async () => { inspectionToggle().props.onClick() })
  assert.equal(count('/results/competitor'), 1, 'selecting another submission immediately loads its results')
  assert.equal(inspectionToggle().props['aria-expanded'], true, 'selecting a submission opens its evaluation and source')
  assert.match(markup(), /ICPs become public/, 'opening details still respects the release gate')
  assert.doesNotMatch(markup(), /Public ICP 1/)
  await act(async () => { inspectionToggle().props.onClick() })
  assert.equal(inspectionToggle().props['aria-expanded'], false, 'submission details can be collapsed again')
  const beforeHidden = calls.length
  await setVisibility('hidden')
  await advance(5 * 60_000)
  assert.equal(calls.length, beforeHidden, 'hidden public tabs do no polling')
  benchmarkGated = false
  await setVisibility('visible')
  assert.equal(calls.length, beforeHidden + 4, 'resuming refreshes only visible endpoints once')
  await act(async () => { inspectionToggle().props.onClick() })
  assert.match(markup(), /Public ICP 1/, 'a previously gated benchmark becomes visible after release')
  await act(async () => { historyToggle().props.onClick() })
  assert.match(markup(), /Champion score by day/, 'expanded score history is visible before changing tabs')
  const beforeInactive = calls.length
  await act(async () => { renderer.update(React.createElement(ArenaArchive, { active: false })) })
  await advance(2 * 60_000)
  assert.equal(calls.length, beforeInactive, 'switching to FAQ pauses the kept-mounted competition')
  assert.doesNotMatch(markup(), /Champion score by day/, 'hidden competition must not measure a chart inside the inactive panel')
  await act(async () => { renderer.update(React.createElement(ArenaArchive, { active: true })) })
  assert.equal(calls.length, beforeInactive + 6)
  assert.equal(historyToggle().props['aria-expanded'], true, 'returning to competition preserves expanded score history')
  assert.match(markup(), /Champion score by day/, 'score history returns when competition becomes visible')
  const pending = deferred()
  respond = async (url) => {
    if (url.endsWith(submissionsPath)) await pending.promise
    return publicResponse(url)
  }
  const beforeSlow = count(submissionsPath)
  await advance(3 * 60_000)
  assert.equal(count(submissionsPath), beforeSlow + 1, 'slow detail requests do not overlap or restart on summary updates')
  await act(async () => { pending.resolve() })
  await unmount()

  // Recent rounds retain their review explanations after the latest day moves.
  const reviewFixture = JSON.parse(readFileSync('scripts/fixtures/competition-nov6-public-review-exclusions.json', 'utf8'))
  const recentRound = (date, status = 'stage1') => ({ ...round, round_id: `arena-${date}`, evaluation_date: date, icp_set_date: date, public_at: `${date}T00:00:00Z`, status })
  const nov6 = recentRound('2026-11-06', 'published')
  // A defending champion's summary and the table need the same public rows.
  const heldRound = { ...nov6, baseline: { submission_id: 'baseline', miner_hotkey: '5Baseline', final_score: 55 } }
  const heldSnapshot = { ...snapshot, latest_round: heldRound, latest_completed_round: heldRound, rounds: [heldRound] }
  respond = url => {
    if (url.endsWith(competitionPath)) return Response.json(heldSnapshot)
    if (url.endsWith(submissionsPath)) return Response.json({
      round_id: heldRound.round_id, submissions: [baseline, { ...competitor, status: 'scored', final_score: 51 }],
    })
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.match(markup(), /Best challenger 51/)
  assert.equal(count(submissionsPath), 1, 'the latest result and visible table share one read')
  await advance(60_000)
  assert.equal(count(submissionsPath), 2, 'the next table poll still refreshes')
  await unmount()

  const nov7 = recentRound('2026-11-07')
  const nov8 = recentRound('2026-11-08')
  const reigning = { ...recentRound('2026-11-05', 'published'), promotion_status: 'promoted', champion: { submission_id: 'current-champion', miner_hotkey: '5CurrentChampion', final_score: 88 }, published_at: '2026-11-05T23:00:00Z' }
  let recentSnapshot = { ...snapshot, latest_round: nov7, latest_completed_round: reigning, rounds: [nov7, nov6, reigning] }
  respond = (url) => {
    if (url.endsWith(competitionPath)) return Response.json(recentSnapshot)
    if (url.includes(`/rounds/${nov6.round_id}/submissions`)) return Response.json(reviewFixture)
    if (url.endsWith('/benchmark')) return Response.json({ error: 'not released' }, { status: 403 })
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.ok(roundSelect(), 'a recent-round selector must make older review exclusions reachable')
  assert.equal(calls.some((url) => url.includes(reigning.round_id)), false, 'a published champion needs no separate submission lookup')
  assert.equal(roundSelect().props.value, nov7.round_id, 'the initial view retains the latest round')
  const renderedText = (node) => node.children.map((child) => typeof child === 'string' ? child : renderedText(child)).join('')
  assert.equal(chartLoads, 0, 'a populated but collapsed chart is also deferred')
  await act(async () => { historyToggle().props.onClick() })
  assert.equal(chartLoads, 1, 'a visible score series loads the chart')
  assert.match(markup(), /First published champion score/)
  assert.doesNotMatch(markup(), /Loading chart|Chart unavailable/)
  const Plot = load('src/components/dashboard/ScoreHistoryPlot.tsx').default
  const plot = () => renderer.root.findByType(Plot).props
  const championBeforeSelection = renderedText(renderer.root.findByProps({ 'aria-label': 'Current champion' }))
  const initialPlot = plot()
  const initialOptions = roundSelect().props.options
  await act(async () => { roundSelect().props.onChange(nov6.round_id) })
  assert.equal(plot().points, initialPlot.points, 'changing the selected round should reuse the same champion series')
  assert.ok(plot() === initialPlot, 'changing the selected round should not redraw the visible chart')
  assert.equal(roundSelect().props.options, initialOptions, 'round selection should reuse the same menu')
  assert.equal(roundSelect().props.value, nov6.round_id)
  assert.ok(calls.some((url) => url.includes(`/rounds/${nov6.round_id}/submissions`)))
  assert.equal(markup().split('Rejected: unsupported claims or evidence').length - 1, 16, 'all eight recorded rejection labels remain visible in desktop and mobile cells')
  assert.match(markup(), /Code review failed · invalid reviewer response/)
  const scoreCells = renderer.root.findAllByType('td').filter((cell) => cell.props.className?.includes('text-right'))
  assert.equal(scoreCells.length, 9)
  assert.ok(scoreCells.every((cell) => renderedText(cell) === '—'), 'every excluded submission must retain its missing score')
  for (const row of reviewFixture.submissions) {
    await act(async () => { renderer.root.findAllByType('button').find((button) => button.props.title === row.submission_id).props.onClick() })
    assert.match(markup(), row.status === 'review_rejected' ? /Support each factual claim with retrieved source evidence/ : /no code violation was confirmed/)
    assert.match(markup(), /Source was not published because this submission was not evaluated/)
    assert.doesNotMatch(markup(), /View source|0\.00/)
  }
  assert.equal(calls.some((url) => url.includes('/results/') || url.endsWith('/code')), false, 'review exclusions do not fetch result or source data')
  assert.equal(renderedText(renderer.root.findByProps({ 'aria-label': 'Current champion' })), championBeforeSelection, 'choosing an evaluation day must not replace the current champion')
  const updated = { ...reigning, champion: { ...reigning.champion, final_score: 89 } }
  recentSnapshot = { ...recentSnapshot, latest_round: nov8, latest_completed_round: updated, rounds: [nov8, nov7, nov6, updated] }
  await advance(60_000)
  assert.equal(plot().points[0].score, 89, 'an updated champion score must reach the visible chart')
  await act(async () => { historyToggle().props.onClick() })
  assert.equal(roundSelect().props.value, nov6.round_id, 'polling preserves a deliberate recent-round selection')
  assert.match(markup(), /no code violation was confirmed/)
  recentSnapshot = { ...recentSnapshot, rounds: [nov8, nov7, reigning] }
  await advance(60_000)
  assert.equal(roundSelect().props.value, nov8.round_id, 'a round removed from the public window falls back to the latest round')
  assert.doesNotMatch(markup(), /no code violation was confirmed|nov6-public-excluded/)
  assert.equal(calls.some((url) => url.includes('/history')), false, 'round selection must not change or load History membership')
  await unmount()
  recentSnapshot = { ...recentSnapshot, latest_round: nov7, rounds: [nov7, nov6, reigning] }
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  recentSnapshot = { ...recentSnapshot, latest_round: nov8, rounds: [nov8, nov7, nov6, reigning] }
  await advance(60_000)
  assert.equal(roundSelect().props.value, nov8.round_id, 'without a deliberate choice the default continues to follow the latest round')
  await unmount()

  // A failed submissions poll keeps the existing snapshot and its in-flight result.
  const heldResult = deferred()
  const heldBenchmark = deferred()
  let resultSignal
  let benchmarkSignal
  respond = (url, options) => {
    if (url.endsWith('/benchmark')) {
      benchmarkSignal = options.signal
      return heldBenchmark.promise
    }
    if (url.endsWith('/results/competitor?view=archive')) {
      resultSignal = options?.signal
      return heldResult.promise
    }
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  const competitorButton = () => renderer.root.findAllByType('button').find(button => button.props.title === 'competitor')
  await act(async () => { competitorButton().props.onClick() })
  assert.equal(count('/results/competitor'), 1)
  respond = url => url.endsWith(submissionsPath) ? new Response(null, { status: 502 }) : publicResponse(url)
  await advance(60_000)
  assert.match(markup(), /Last known submissions/)
  assert.equal(count('/results/competitor'), 1, 'failed refreshes must not restart a pending result')
  assert.equal(resultSignal.aborted, false)
  await act(async () => { competitorButton().props.onClick() })
  assert.equal(resultSignal.aborted, true, 'collapse should cancel the network request')
  assert.equal(benchmarkSignal?.aborted, true, 'collapse should also cancel the benchmark')
  await act(async () => {
    heldResult.resolve(publicResponse('/rounds/' + round.round_id + '/results/competitor'))
    heldBenchmark.resolve(publicResponse('/rounds/' + round.round_id + '/benchmark'))
  })
  assert.doesNotMatch(markup(), /Agent evaluation/)
  const freshBenchmark = deferred()
  respond = url => url.endsWith('/benchmark') ? freshBenchmark.promise : publicResponse(url)
  await act(async () => { competitorButton().props.onClick() })
  assert.doesNotMatch(markup(), /Public ICP 1/, 'a cancelled response must not populate the reopened evaluation')
  await act(async () => { freshBenchmark.resolve(publicResponse('/rounds/' + round.round_id + '/benchmark')) })
  assert.match(markup(), /Public ICP 1/)
  await unmount()

  // A published benchmark may be retained through a transport failure. A
  // public release gate is authoritative, even after earlier successful reads.
  respond = publicResponse
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, {
    round: normalizedRound, active: true, inspectionOnly: true, initialSubmissionId: 'competitor',
  }), rendererOptions) })
  assert.match(markup(), /Public ICP 1/)
  benchmarkGated = true
  await advance(60_000)
  assert.doesNotMatch(markup(), /Public ICP 1/, 'a new release gate hides previously visible benchmark text')
  assert.match(markup(), /ICPs become public/)
  benchmarkGated = false
  await advance(60_000)
  assert.match(markup(), /Public ICP 1/)
  respond = url => url.endsWith('/benchmark') ? new Response(null, { status: 502 }) : publicResponse(url)
  await advance(60_000)
  assert.match(markup(), /Public ICP 1/)
  assert.match(markup(), /Last known benchmark/, 'the detail view must flag an old benchmark even if the table refresh succeeds')
  assert.doesNotMatch(markup(), /Last known submissions/)
  respond = url => url.endsWith('/benchmark') ? Response.json({}) : publicResponse(url)
  await advance(60_000)
  assert.match(markup(), /Last known benchmark/)
  assert.match(markup(), /Public ICP 1/, 'a malformed response cannot replace a valid public benchmark')
  respond = url => url.endsWith(submissionsPath) ? new Response(null, { status: 502 }) : publicResponse(url)
  await advance(60_000)
  assert.match(markup(), /Last known submission/)
  assert.doesNotMatch(markup(), /Last known benchmark/)
  respond = url => url.endsWith(submissionsPath) ? new Response(null, { status: 403 }) : publicResponse(url)
  await advance(60_000)
  assert.doesNotMatch(markup(), /Agent evaluation|Public ICP 1|Last known submission/)
  assert.match(markup(), /did not return public data/)
  respond = publicResponse
  await advance(60_000)
  assert.match(markup(), /Public ICP 1/)
  await act(async () => { renderer.update(React.createElement(RoundWorkspace, {
    round: { ...normalizedRound, publicAt: '2026-10-25T00:00:00Z' },
    active: true, inspectionOnly: true, initialSubmissionId: 'competitor',
  })) })
  assert.doesNotMatch(markup(), /Public ICP 1/, 'a cached benchmark must still match the current release schedule')
  await unmount()

  // Slow benchmarks must not hide ready submissions or block table updates.
  const slowBenchmark = deferred()
  respond = async (url) => {
    if (url.endsWith('/benchmark')) await slowBenchmark.promise
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  assert.equal(count('/benchmark'), 0)
  assert.match(markup(), /5Competitor/)
  assert.doesNotMatch(markup(), /Loading submissions/)
  const toggle = () => renderer.root.findAllByType('button').find((button) => button.props.title === 'competitor')
  await act(async () => { toggle().props.onClick() })
  assert.equal(count('/benchmark'), 1)
  assert.equal(count('/results/competitor'), 1)
  const beforeSlowBenchmark = count(submissionsPath)
  await advance(60_000)
  assert.equal(count(submissionsPath), beforeSlowBenchmark + 1, 'table refresh continues while the benchmark is pending')
  assert.equal(count('/benchmark'), 1, 'slow benchmark requests never overlap')
  await act(async () => { slowBenchmark.resolve() })
  assert.match(markup(), /Public ICP 1/)
  await act(async () => { toggle().props.onClick() })
  const collapsedBenchmark = count('/benchmark')
  const collapsedResults = count('/results/competitor')
  await advance(60_000)
  assert.equal(count('/benchmark'), collapsedBenchmark, 'collapsed benchmarks stop polling')
  assert.equal(count('/results/competitor'), collapsedResults, 'collapsed results stop polling')
  await unmount()

  // Live counts, task retries, and recorded run versions advance with each poll.
  const taskCounts = { queued: 0, active: 0, completed: 0, failed: 0, retrying: 2 }
  competitor.evaluation = { state: 'retrying', validators: [], counts: taskCounts, code_versions: [] }
  respond = publicResponse
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  assert.match(markup(), /Evaluation retrying/)
  await act(async () => { renderer.root.findByType(CompetitionSelect).props.onChange('retrying') })
  assert.match(markup(), /competitor/)
  competitor.evaluation = { state: 'evaluating', validators: [{ hotkey: '5Validator', phase: 'executing', commit: 'c'.repeat(40), working_tree: 'clean' }], counts: { ...taskCounts, active: 1, retrying: 1 }, code_versions: [{ validator_hotkey: '5Validator', phase: 'executing', commit: 'c'.repeat(40), working_tree: 'clean' }] }
  await advance(60_000)
  assert.match(markup(), /Running/)
  assert.doesNotMatch(markup(), /cccccccccccc|File state not recorded/)
  assert.match(markup(), /5Validator/)
  assert.match(markup(), /retrying tasks/)
  competitor.evaluation = { state: 'failed', validators: [], counts: { ...taskCounts, failed: 2, retrying: 0 }, code_versions: competitor.evaluation.code_versions }
  await advance(60_000)
  assert.match(markup(), /No miners match these filters/)
  await act(async () => { renderer.root.findByType(CompetitionSelect).props.onChange('failed') })
  assert.match(markup(), /Evaluation failed/)
  competitor.status = 'scored'
  competitor.evaluation = { ...competitor.evaluation, state: 'completed', counts: { ...taskCounts, completed: 2, retrying: 0 } }
  await advance(60_000)
  await act(async () => { renderer.root.findByType(CompetitionSelect).props.onChange('scored') })
  assert.match(markup(), /Scored/)
  await act(async () => { renderer.root.findAllByType('button').find((button) => button.props.title === 'competitor').props.onClick() })
  assert.match(markup(), /Submission · /)
  assert.match(markup(), /Miner hotkey · /)
  assert.match(markup(), /Evaluation run versions/)
  assert.match(markup(), new RegExp('c'.repeat(40)))
  assert.equal(calls.some((url) => url.endsWith('/code')), false)
  await unmount()
  competitor.status = 'scoring'
  competitor.evaluation = { state: 'evaluating', validators: [{ hotkey: '5Validator', phase: 'scoring' }] }

  // A transient source failure must be recoverable without reloading the page.
  let sourceAttempts = 0
  respond = (url) => {
    if (url.endsWith(submissionsPath)) return Response.json({ round_id: round.round_id, submissions: [{ ...baseline, code: { available: true } }, competitor] })
    if (url.endsWith('/code')) {
      sourceAttempts += 1
      if (sourceAttempts === 2) return new Response(null, { status: 403 })
      return sourceAttempts === 1 ? Response.json({ error: 'temporary failure' }, { status: 502 }) : Response.json({
        submission_id: 'baseline', files: [{ path: 'agent.py', content: 'recovered source' }, { path: 'README.md', content: 'source readme' }],
      })
    }
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  const sourceButton = (label) => renderer.root.findAllByType('button').find((button) => button.props.children === label)
  await act(async () => { renderer.root.findAllByType('button').find((button) => button.props.title === 'baseline').props.onClick() })
  const icpProps = () => renderer.root.findByType(IcpList).props
  const firstIcps = icpProps()
  await act(async () => { sourceButton('View source').props.onClick() })
  assert.match(markup(), /Released source is temporarily unavailable/)
  assert.ok(sourceButton('Retry source'), 'a failed source request must offer an immediate retry')
  await act(async () => { sourceButton('Retry source').props.onClick() })
  assert.equal(sourceAttempts, 2)
  assert.match(markup(), /Source is not public yet/)
  assert.doesNotMatch(markup(), /recovered source|source readme/)
  assert.ok(sourceButton('Retry source'), 'a release delay must be retryable while the row still says available')
  await act(async () => { sourceButton('Retry source').props.onClick() })
  assert.equal(sourceAttempts, 3)
  assert.match(markup(), /recovered source/)
  await act(async () => { renderer.root.findAllByType(CompetitionSelect).find((select) => select.props.label === 'Source file').props.onChange('README.md') })
  assert.match(markup(), /source readme/)
  assert.doesNotMatch(markup(), /recovered source|Released source is temporarily unavailable/)
  assert.ok(icpProps() === firstIcps, 'source requests and file selection should leave the score report alone')
  await advance(60_000)
  assert.ok(icpProps() !== firstIcps, 'an updated benchmark should reach the visible report')
  assert.match(markup(), /source readme/, 'refreshing a released submission keeps the selected file')
  assert.equal(sourceAttempts, 3, 'polling does not download source again')
  const clearFilters = () => sourceButton('Clear filters')
  assert.equal(clearFilters().props.disabled, true)
  await act(async () => { renderer.root.findByType('input').props.onChange({ target: { value: '5Competitor' } }) })
  assert.doesNotMatch(markup(), /source readme/)
  assert.equal(clearFilters().props.disabled, false)
  await act(async () => { clearFilters().props.onClick() })
  assert.match(markup(), /source readme/, 'clearing a filter restores the selected file without a new request')
  assert.equal(sourceAttempts, 3)
  respond = publicResponse
  await advance(60_000)
  assert.doesNotMatch(markup(), /source readme|recovered source/, 'a new source lock must remove the open preview')
  assert.equal(sourceButton('Source locked').props.disabled, true)
  assert.equal(sourceButton('Retry source'), undefined)
  await unmount()

  // Selecting the same ID again must not make an old response current.
  const heldSource = deferred()
  let sourceSignal
  respond = (url, options) => {
    if (url.endsWith(submissionsPath)) return Response.json({ round_id: round.round_id, submissions: [{ ...baseline, code: { available: true } }, competitor] })
    if (url.endsWith('/code')) {
      sourceSignal = options?.signal
      return heldSource.promise
    }
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  const selectBaseline = () => renderer.root.findAllByType('button').find((button) => button.props.title === 'baseline').props.onClick()
  await act(async () => { selectBaseline() })
  await act(async () => { sourceButton('View source').props.onClick() })
  await act(async () => { competitorButton().props.onClick() })
  await act(async () => { selectBaseline() })
  await act(async () => { heldSource.resolve(Response.json({ submission_id: 'baseline', files: [{ path: 'old.py', content: 'obsolete preview' }] })) })
  assert.doesNotMatch(markup(), /obsolete preview/)
  assert.equal(sourceSignal?.aborted, true, 'switching submissions should stop the obsolete download')
  assert.ok(sourceButton('View source'), 'the next preview still needs an explicit request')
  await unmount()

  // A new round still starts fetching immediately and ignores the old request.
  const oldRound = deferred()
  respond = async (url) => {
    if (url.endsWith(competitionPath)) return Response.json(twoRounds)
    if (url.includes('/arena-2026-09-22/')) {
      await oldRound.promise
      return Response.json({ round_id: round.round_id, submissions: [{ ...competitor, miner_hotkey: '5Delayed' }] })
    }
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  await act(async () => { roundSelect().props.onChange(nextRound.round_id) })
  assert.match(markup(), /5Competitor/, 'the new round loads before the earlier read settles')
  await act(async () => { oldRound.resolve() })
  assert.doesNotMatch(markup(), /5Delayed/)
  assert.equal(count('/arena-2026-09-23' + submissionsPath), 1)
  assert.equal(count('/arena-2026-09-22/results/baseline'), 0, 'a completed old-round request cannot select an old submission')
  assert.equal(count('/arena-2026-09-23/results/baseline'), 0, 'new-round details remain on demand')
  await unmount()

  // Rank fresh snapshots before filtering or pagination, preserving ties and missing scores.
  const scored = { ...competitor, status: 'scored', evaluation: undefined, final_score: 20 }
  let rankedRows = [competitor, { ...scored, submission_id: 'tie' }, { ...scored, submission_id: 'second' }, baseline]
  respond = url => url.endsWith(submissionsPath)
    ? Response.json({ round_id: round.round_id, submissions: rankedRows })
    : publicResponse(url)
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  const displayedIds = () => renderer.root.findAllByType('button')
    .filter(button => button.props.id?.startsWith('evaluation-toggle-')).map(button => button.props.title)
  assert.deepEqual(displayedIds(), ['baseline', 'tie', 'second', 'competitor'])
  await act(async () => { renderer.root.findByType('input').props.onChange({ target: { value: '5Competitor' } }) })
  assert.deepEqual(displayedIds(), ['tie', 'second', 'competitor'])
  rankedRows = [{ ...scored, final_score: 30 }, ...rankedRows.slice(1)]
  await advance(60_000)
  assert.deepEqual(displayedIds(), ['competitor', 'tie', 'second'])
  await unmount()

  // Filtering applies before pagination, including miners beyond the first page.
  respond = (url) => url.endsWith(submissionsPath) ? Response.json({ round_id: round.round_id,
    submissions: Array.from({ length: 32 }, (_, index) => ({ ...competitor, submission_id: `miner-${index}`, miner_hotkey: `5Miner${index}`, ...(index === 31 ? { status: 'review_rejected', evaluation: undefined } : {}) })) }) : publicResponse(url)
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true }), rendererOptions) })
  assert.match(markup(), /Page /); assert.equal(renderer.root.findByProps({ 'aria-live': 'polite' }).children.at(-1), '1')
  assert.doesNotMatch(markup(), /miner-31/)
  await act(async () => { renderer.root.findByType('input').props.onChange({ target: { value: '5Miner31' } }) })
  assert.match(markup(), /miner-31/)
  assert.match(markup(), /Code review rejected/)
  assert.match(markup(), /1 match · /, 'one filtered submission uses a singular result label')
  await act(async () => { renderer.root.findByType('input').props.onChange({ target: { value: '' } }); renderer.root.findByType(CompetitionSelect).props.onChange('rejected') })
  assert.match(markup(), /miner-31/)
  await act(async () => { renderer.root.findAllByType('button').find((button) => button.props.children === 'Clear filters').props.onClick() })
  assert.equal(renderer.root.findByType('input').props.value, '')
  assert.equal(renderer.root.findByType(CompetitionSelect).props.value, 'all')
  assert.match(markup(), /miner-0/)
  assert.doesNotMatch(markup(), /miner-31/)
  await act(async () => { renderer.root.findAllByType('button').find(button => button.props.title === 'miner-0').props.onClick() })
  await act(async () => { pageButton('Next').props.onClick() })
  await advance(60_000)
  assert.equal(count('/results/miner-0'), 1, 'paging away stops detail refreshes')
  assert.equal(count('/benchmark'), 1)
  await unmount()

  // A missing archived submission must never silently select the baseline.
  respond = publicResponse
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: normalizedRound, active: true, inspectionOnly: true, initialSubmissionId: 'missing-miner' }), rendererOptions) })
  assert.match(markup(), /Submission details are unavailable/)
  assert.equal(count('/results/baseline'), 0)
  assert.equal(count('/results/missing-miner'), 0)
  assert.equal(count('/benchmark'), 0, 'a missing archived row does not need a benchmark')
  await unmount()

  // The opened historical evaluation refreshes its own model's run metadata.
  competitor.status = 'scored'
  competitor.evaluation = { state: 'completed', validators: [], counts: { queued: 0, active: 0, completed: 2, failed: 0, retrying: 0 }, code_versions: [{ validator_hotkey: '5HistoricalValidator', phase: 'scoring', commit: 'd'.repeat(40), working_tree: 'unknown' }] }
  await act(async () => { renderer = TestRenderer.create(React.createElement(RoundWorkspace, { round: { ...normalizedRound, status: 'published' }, active: true, inspectionOnly: true, initialSubmissionId: 'competitor' }), rendererOptions) })
  assert.match(markup(), /5HistoricalValidator/)
  assert.match(markup(), new RegExp('d'.repeat(40)))
  assert.match(markup(), /File state not recorded/)
  assert.match(markup(), /linked commit is the checkout’s base version/)
  const historicalResultReads = count('/results/competitor')
  assert.equal(historicalResultReads, 1, 'only a matched history entry requests results')
  competitor.evaluation.code_versions[0].commit = 'e'.repeat(40)
  await advance(60_000)
  assert.match(markup(), new RegExp('e'.repeat(40)))
  assert.doesNotMatch(markup(), new RegExp('d'.repeat(40)))
  assert.equal(count('/results/competitor'), historicalResultReads + 1, 'historical selected results refresh with submissions')
  await unmount()
  competitor.status = 'scoring'
  competitor.evaluation = { state: 'evaluating', validators: [{ hotkey: '5Validator', phase: 'scoring' }] }

  const buttonWith = (text) => renderer.root.findAllByType('button').find((button) => button.props.children === text)
  // Failed reads can be retried independently, without starting a second poll.
  const retryButton = label => renderer.root.findAllByType('button').find(b => b.children.includes(label))
  respond = url => url.endsWith('/metagraph/names') ? publicResponse(url) : new Response(null, { status: 503 })
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.ok(retryButton('Retry rounds'), 'failed rounds must be retryable without waiting 60 seconds')
  const pendingRounds = deferred()
  respond = url => url.endsWith(competitionPath) ? pendingRounds.promise : new Response(null, { status: 503 })
  await act(async () => { retryButton('Retry rounds').props.onClick() })
  assert.equal(retryButton('Retrying…').props.disabled, true)
  assert.equal(count(competitionPath), 2)
  assert.equal(count('/current'), 1)
  await act(async () => { pendingRounds.resolve(publicResponse(competitionPath)) })
  assert.ok(retryButton('Retry rewards'), 'failed reward status must be retryable before the five-minute poll')
  assert.ok(retryButton('Retry submissions'))
  respond = url => url.endsWith('/current') ? Response.json({ reward_mode: 'fixed_collection_quotes' }) : publicResponse(url)
  await act(async () => { retryButton('Retry rewards').props.onClick() })
  assert.match(markup(), /Champion allocation is 0%/)
  assert.equal(count(submissionsPath), 1)
  await act(async () => { retryButton('Retry submissions').props.onClick() })
  assert.match(markup(), /5Competitor/)
  assert.equal(count(submissionsPath), 2)
  assert.equal(count(competitionPath), 2)
  assert.equal(count('/current'), 2)
  assert.equal(count('/metagraph/names'), 1)
  await advance(60_000)
  assert.equal(count(competitionPath), 3)
  assert.equal(count(submissionsPath), 3)
  assert.equal(count('/current'), 2)
  await unmount()

  // A successful HTTP status can still carry an incomplete round list.
  let roundList
  respond = url => url.endsWith(competitionPath)
    ? Response.json({ ...snapshot, latest_round: null, rounds: roundList })
    : publicResponse(url)
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.ok(retryButton('Retry rounds'), 'a missing list is unavailable')
  assert.doesNotMatch(markup(), /No production competition round/)
  roundList = [round]
  await act(async () => { retryButton('Retry rounds').props.onClick() })
  assert.match(markup(), /5Competitor/)
  for (const invalid of [null, [{}], [round, null]]) {
    roundList = invalid
    await advance(60_000)
    assert.match(markup(), /Showing data from/)
    assert.match(markup(), /5Competitor/)
    assert.ok(retryButton('Retry rounds'))
  }
  roundList = []
  await act(async () => { retryButton('Retry rounds').props.onClick() })
  assert.match(markup(), /No production competition round/)
  assert.doesNotMatch(markup(), /5Competitor|Showing data from|Retry rounds/)
  await unmount()

  const archiveSignals = []
  const background = deferred()
  respond = (url, { signal }) => {
    archiveSignals.push(signal)
    return background.promise
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.equal(archiveSignals.length, 3)
  await unmount()
  assert.ok(archiveSignals.every(signal => signal?.aborted), 'leaving archive cancels names, rewards and rounds')
  await act(async () => { background.resolve(new Response(null, { status: 503 })) })

  // History has a separate endpoint. A stalled rounds request must not block it.
  const slowCompetition = deferred()
  let competitionSignal
  respond = (url, options) => {
    if (url.endsWith(competitionPath)) {
      competitionSignal = options.signal
      return slowCompetition.promise
    }
    if (url.includes('/history?')) return Response.json({ rounds: [], submissions: [], next_cursor: null })
    return publicResponse(url)
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  assert.match(markup(), /Loading competition/)
  assert.ok(!buttonWith('Browse history').props.disabled, 'history is independent of the rounds response')
  await act(async () => { buttonWith('Browse history').props.onClick() })
  assert.match(markup(), /No published submissions match these filters/)
  assert.equal(competitionSignal?.aborted, true)
  await act(async () => { slowCompetition.resolve(new Response(null, { status: 503 })) })
  assert.doesNotMatch(markup(), /Loading competition|Competition data is temporarily unavailable/)
  assert.equal(count(submissionsPath), 0)
  respond = publicResponse
  await act(async () => { buttonWith('Back to rounds').props.onClick() })
  assert.match(markup(), /5Competitor/)
  assert.equal(count(competitionPath), 2)
  await unmount()

  // Recovery can publish a blocked entrant in history without a current submission.
  const blocked = { round_id: round.round_id, submission_id: 'blocked', miner_hotkey: '5Blocked', status: 'provider_blocked', final_score: null }
  respond = (url) => url.includes('/history?')
    ? Response.json({ rounds: [{ ...round, status: 'published' }], submissions: [blocked], next_cursor: null })
    : publicResponse(url)
  await act(async () => { renderer = TestRenderer.create(React.createElement(ArenaArchive), rendererOptions) })
  await act(async () => { buttonWith('Browse history').props.onClick() })
  const competitionReads = count(competitionPath)
  await advance(5 * 60_000)
  assert.equal(count(competitionPath), competitionReads, 'history does not poll the hidden competition')
  assert.match(markup(), /Provider blocked/)
  await act(async () => { renderer.root.findByProps({ title: '5Blocked' }).props.onClick() })
  assert.match(markup(), /Provider blocked/)
  assert.doesNotMatch(markup(), /5Baseline|View source/)
  assert.equal(calls.some((url) => url.includes('/results/') || url.endsWith('/code')), false)
  await act(async () => { buttonWith('Back to rounds').props.onClick() })
  assert.equal(count(competitionPath), competitionReads + 1)
  await unmount()

  let pageFailure = true
  const nextHistory = deferred()
  const oldHistory = deferred()
  respond = async (url) => {
    if (!url.includes('/history?')) return publicResponse(url)
    const params = new URLSearchParams(url.split('?')[1])
    if (params.get('hotkey') === 'OldMiner') await oldHistory.promise
    if (params.get('cursor')) {
      if (pageFailure) return new Response(null, { status: 503 })
      await nextHistory.promise
    }
    return Response.json({ rounds: [{ ...round, status: 'published' }], submissions: [{ ...competitor,
      round_id: round.round_id, miner_hotkey: params.get('hotkey') || 'AllMiners', final_score: 0,
    }], next_cursor: params.get('cursor') ? null : 'next_page' })
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(CompetitionHistory, { active: true }), rendererOptions) })
  const historyForm = () => renderer.root.findByType('form')
  const inputs = historyForm().findAllByType('input')
  assert.deepEqual(inputs.map(input => input.props.name), ['hotkey', 'day'])
  assert.ok(inputs.every(input => input.props.value === undefined), 'typing should not update React results before submit')
  const search = async (hotkey, day = '') => {
    await act(async () => historyForm().props.onSubmit({ preventDefault() {}, currentTarget: { hotkey, day } }))
  }
  await search('OldMiner')
  await search('  NewMiner  ', '2026-11-22')
  assert.ok(calls.some(url => url.endsWith('hotkey=NewMiner&day=2026-11-22')))
  assert.match(markup(), /NewMiner/, 'a slow previous filter must not block a new search')
  await act(async () => { oldHistory.resolve() })
  assert.match(markup(), /NewMiner/)
  assert.doesNotMatch(markup(), /OldMiner/)
  await act(async () => { renderer.root.findAllByType('button').find((button) => button.props.children === 'Next').props.onClick() })
  assert.equal(renderer.root.findByProps({ 'aria-live': 'polite' }).children.at(-1), '1')
  assert.match(markup(), /NewMiner/)
  assert.match(markup(), /Showing the last available history/)
  const beforeManualRetry = calls.length
  await act(async () => { buttonWith('Retry').props.onClick() })
  assert.equal(calls.length, beforeManualRetry + 1, 'Retry starts a read immediately when idle')
  assert.match(markup(), /Showing the last available history/)
  pageFailure = false
  const beforeHistoryRecovery = calls.length
  await advance(300_000)
  assert.equal(calls.length, beforeHistoryRecovery + 1)
  await act(async () => { buttonWith('Retry').props.onClick() })
  assert.equal(calls.length, beforeHistoryRecovery + 1, 'Retry should join the current history page request')
  assert.equal(cellText(renderer.root.findByProps({ 'aria-live': 'polite' })), 'Loading page 2…')
  assert.match(markup(), /NewMiner/, 'keep the last confirmed rows until the page arrives')
  assert.ok(pageButton('Next').props.disabled)
  await act(async () => { nextHistory.resolve() })
  assert.equal(renderer.root.findByProps({ 'aria-live': 'polite' }).children.at(-1), '2')
  assert.ok(calls.some((url) => url.includes('cursor=next_page') && url.includes('hotkey=NewMiner') && url.includes('day=2026-11-22')))
  const normalHistory = respond
  const slowHistory = deferred()
  let historySignal
  respond = (url, options) => {
    if (!url.includes('cursor=next_page')) return normalHistory(url)
    historySignal = options.signal
    return slowHistory.promise
  }
  await advance(300_000)
  await act(async () => { pageButton('Previous').props.onClick() })
  assert.equal(renderer.root.findByProps({ 'aria-live': 'polite' }).children.at(-1), '1',
    'Previous must not queue behind a background history refresh')
  assert.equal(historySignal?.aborted, true)
  await act(async () => { slowHistory.resolve(new Response(null, { status: 503 })) })
  assert.doesNotMatch(markup(), /Showing the last available history|Loading page/)
  respond = normalHistory
  let focused = false
  const form = { querySelector: () => ({ focus() { focused = true } }) }
  assert.equal(buttonWith('Clear').props.type, 'reset')
  await act(async () => historyForm().props.onReset({ currentTarget: form }))
  assert.equal(focused, true)
  assert.match(markup(), /AllMiners/)
  assert.equal(calls.at(-1), '/api/research-lab/history?view=archive&hotkey=')
  const afterClear = calls.length
  await act(async () => historyForm().props.onReset({ currentTarget: form }))
  assert.equal(calls.length, afterClear, 'resetting an unfiltered form does not refetch it')
  await unmount()

  let adminStatus = 'stage1'
  let adminPending = null
  let adminFail = false
  respond = async () => {
    if (adminPending) await adminPending.promise
    if (adminFail) throw new Error('temporary failure')
    return Response.json({
      arena: { activeRound: { roundId: round.round_id, status: adminStatus }, publishedBaseline: null, publishedWinner: null },
      gateway: { commitSha: null, sourceAvailable: false },
    })
  }
  await act(async () => { renderer = TestRenderer.create(React.createElement(AdminResearchLab), rendererOptions) })
  assert.equal(calls.length, 1)
  await advance(30_000)
  assert.equal(calls.length, 2)
  await setVisibility('hidden')
  await advance(5 * 60_000)
  assert.equal(calls.length, 2, 'hidden admin tabs do no Arena polling')
  adminStatus = 'published'
  await setVisibility('visible')
  assert.equal(calls.length, 3)
  assert.match(markup(), /published/, 'resuming the admin tab displays fresh data')
  adminPending = deferred()
  await advance(3 * 30_000)
  assert.equal(calls.length, 4, 'a slow admin refresh cannot overlap')
  await act(async () => { adminPending.resolve() })
  adminPending = null
  adminFail = true
  await advance(30_000)
  assert.match(markup(), /temporary failure/)
  assert.match(markup(), /published/, 'an error preserves the last successful status')
  adminFail = false
  await advance(30_000)
  assert.doesNotMatch(markup(), /temporary failure/, 'the next poll recovers without a reload')
  await unmount()
  // Exercise the actual event and all three reads, including a manual refresh during a poll.
  const { AdminMetagraph } = load('src/app/admin/_components/AdminMetagraph.tsx')
  const { AdminRefreshButton } = load('src/app/admin/_components/AdminRefreshButton.tsx')

  const validatorToggle = () => renderer.root.findByProps({ 'aria-controls': 'metagraph-validator-details' })
  const firstGraph = deferred()
  let graphResponse = () => firstGraph.promise
  respond = url => url.startsWith('/api/metagraph') ? graphResponse() : Response.json({ error: 'No live epoch' }, { status: 503 })
  await act(async () => { renderer = TestRenderer.create(React.createElement(AdminMetagraph), rendererOptions) })
  assert.match(markup(), /Loading validators/)
  assert.doesNotMatch(markup(), /0 validators/, 'a pending first read is not a validator count')
  await act(async () => { validatorToggle().props.onClick() })
  assert.equal(renderer.root.findByProps({ 'aria-label': 'Search validators' }).props.type, 'search')
  assert.match(markup(), /Reading the latest metagraph/)
  await act(async () => { firstGraph.resolve(Response.json({ error: 'Graph unavailable' })) })
  assert.match(markup(), /Graph unavailable/)
  assert.match(markup(), /Validator count unavailable/)
  assert.doesNotMatch(markup(), /0 validators|No active validators|Reading the latest metagraph/, 'a failed first read is not an empty roster')
  graphResponse = () => Response.json({ hotkeyToUid: {}, currentBlock: 50, tempo: 360, subnetEpochIndex: 2 })
  await advance(30_000)
  assert.match(markup(), /0 validators/)
  assert.match(markup(), /No active validators/, 'a confirmed empty roster is a valid result')
  assert.doesNotMatch(markup(), /Graph unavailable/)
  await unmount()

  const paths = () => calls.map(url => url.split('?')[0]).sort()
  const reads = ['/api/admin/research-lab', '/api/admin/subnet-epoch', '/api/metagraph']
  const researchResponse = respond
  const pendingGraph = deferred()
  let holdGraph = false
  respond = async url => {
    if (url.startsWith('/api/admin/research-lab')) return researchResponse(url)
    if (url.startsWith('/api/admin/subnet-epoch')) {
      if (!holdGraph) return Response.json({ error: 'No live epoch' }, { status: 503 })
      return Response.json({
        schemaVersion: 'subnet71.subnet_epoch_state.v1', headKind: 'best', blockHash: '0x' + 'a'.repeat(64),
        observedAt: new Date().toISOString(), currentBlock: 50, subnetEpochIndex: 2, tempo: 360,
        blocksElapsed: 50, blocksRemaining: 310,
      })
    }
    if (holdGraph) await pendingGraph.promise
    return Response.json({ hotkeyToUid: {}, currentBlock: 50, tempo: 360, subnetEpochIndex: 2 })
  }
  calls.length = 0
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(AdminRefreshButton),
      React.createElement(AdminMetagraph), React.createElement(AdminResearchLab)), rendererOptions)
  })
  assert.deepEqual(paths(), reads)
  assert.equal(timers.size, 2, 'only the two data polls are needed before the first epoch snapshot')
  calls.length = 0
  await setVisibility('hidden')
  assert.equal(timers.size, 0, 'hidden admin panels must not tick')
  await advance(60_000)
  assert.deepEqual(paths(), [])
  holdGraph = true
  await setVisibility('visible')
  assert.deepEqual(paths(), reads)
  const refreshButton = () => renderer.root.findByProps({ title: 'Refresh admin data' })
  calls.length = 0
  await act(async () => { refreshButton().props.onClick() })
  assert.deepEqual(paths(), reads.slice(0, 1), 'the pending metagraph and epoch cycle is reused')
  assert.equal(refreshButton().props.disabled, true)
  assert.equal(refreshButton().props['aria-busy'], true, 'refresh progress must be available without animation')
  const panelRefresh = () => renderer.root.findAllByType('button').find(b => b.children.includes('Refresh now'))
  assert.equal(panelRefresh().props['aria-busy'], true)
  await act(async () => { pendingGraph.resolve() })
  assert.equal(refreshButton().props.disabled, false)
  assert.equal(refreshButton().props['aria-busy'], false)
  assert.equal(panelRefresh().props['aria-busy'], false)

  assert.match(markup(), /310 remaining/)
  assert.equal(timers.size, 3, 'the clock starts once a snapshot is available')
  await setVisibility('hidden')
  assert.equal(timers.size, 0, 'a hidden countdown does no work')
  calls.length = 0
  await setVisibility('visible')
  assert.deepEqual(paths(), reads)
  assert.equal(timers.size, 3, 'resuming restarts just one clock')

  // Manual and scheduled refreshes share the panel lifetime, including a pending read.
  const pendingAdmin = deferred()
  const signals = []
  respond = (url, { signal }) => {
    signals.push(signal)
    return pendingAdmin.promise
  }
  calls.length = 0
  await act(async () => { refreshButton().props.onClick() })
  await advance(30_000)
  assert.deepEqual(paths(), reads, 'a timer must not duplicate a manual refresh')
  await unmount()
  assert.ok(signals.every(signal => signal?.aborted), 'leaving admin cancels all three pending reads')
  await act(async () => { pendingAdmin.resolve(new Response(null, { status: 503 })) })
  console.log('arena-polling: stable refresh counts, honest submissions failures/empty results, selection, release gates, visibility, slow requests, round changes, and admin recovery passed')
} finally {
  await act(async () => { renderer?.unmount() })
  globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment
  if (previousWindow === undefined) delete globalThis.window
  else globalThis.window = previousWindow
}
