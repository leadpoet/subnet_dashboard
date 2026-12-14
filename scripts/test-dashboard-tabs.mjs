import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import config from '../next.config.mjs'

// Only the existing FAQ link should override the static Collection page.
const { beforeFiles } = await config.rewrites()
assert.deepEqual(beforeFiles.filter(rule => rule.source === '/'), [{
  source: '/',
  has: [{ type: 'query', key: 'tab', value: 'faq' }],
  destination: '/faq',
}])
const faq = await readFile(resolve('src/app/faq/page.tsx'), 'utf8')
assert.match(faq, /<DashboardClient initialTab="faq" \/>/)

const pageSource = await readFile(resolve('src/app/page.tsx'), 'utf8')
const clientSource = await readFile(resolve('src/components/dashboard/DashboardClient.tsx'), 'utf8')
assert.match(pageSource, /<DashboardClient \/>/)
assert.doesNotMatch(clientSource, /fulfillment|\/api\/dashboard/i)

assert.match(clientSource, /<CollectionLab active=/)
assert.match(clientSource, /href="\/archive"/)
assert.doesNotMatch(clientSource, /<ResearchLab |<ArenaArchive /)
const archive = await readFile(resolve('src/app/archive/page.tsx'), 'utf8')
assert.match(archive, /<ArenaArchive \/>/)

console.log('dashboard-tabs: static Collection fallback, FAQ deep links and archive separation passed')
