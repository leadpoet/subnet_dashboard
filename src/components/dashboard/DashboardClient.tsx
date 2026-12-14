'use client'

import { useState } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import Link from 'next/link'
import { FAQ } from './FAQ'
import { CollectionLab } from './CollectionLab'
import { ErrorBoundary } from '@/components/shared/ErrorBoundary'

type DashboardTab = 'research-lab' | 'faq'

const triggerClass = 'relative inline-flex h-10 shrink-0 items-center whitespace-nowrap px-1 text-sm font-medium text-[var(--muted-2)] transition-colors duration-200 hover:text-[var(--platinum)] focus-visible:text-[var(--platinum)] data-[state=active]:text-[var(--white)]'
const panelClass = 'outline-none data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:duration-300'

export function DashboardClient({ initialTab = 'research-lab' }: { initialTab?: DashboardTab }) {
  const [activeTab, setActiveTab] = useState(initialTab)
  // Mount each panel on its first visit, then keep pagination and open answers.
  const [hasSwitched, setHasSwitched] = useState(false)

  function selectTab(value: string) {
    const tab = value === 'faq' ? 'faq' : 'research-lab'
    const url = new URL(window.location.href)
    url.pathname = tab === 'faq' ? '/faq' : '/'
    url.searchParams.delete('tab')
    url.hash = ''
    window.history.replaceState(null, '', url)
    setActiveTab(tab)
    setHasSwitched(true)
  }

  return (
    <div className="dashboard-surface relative min-h-screen">
      <div className="relative z-10 max-w-[1240px] mx-auto px-5 md:px-8">
        <header className="py-6 md:py-8">
          <div className="flex items-center justify-between gap-4">
            <span className="font-display text-[20px] font-semibold tracking-[-0.02em] text-[var(--white)]">
              Subnet 71<span className="block text-xs font-normal tracking-normal text-[var(--muted)] sm:ml-3 sm:inline sm:border-l sm:border-[var(--line-3)] sm:pl-3">Sales research lab</span>
            </span>
            <Link href="/archive" prefetch={false} className="inline-flex min-h-11 items-center text-sm text-[var(--muted)] hover:text-[var(--white)]">Arena archive</Link>
          </div>
        </header>

        <Tabs.Root value={activeTab} onValueChange={selectTab}>
          <Tabs.List aria-label="Dashboard" className="flex items-center gap-8 overflow-x-auto no-scrollbar border-b border-[var(--line)] sm:gap-10">
            <Tabs.Trigger value="research-lab" className={triggerClass}>Collection</Tabs.Trigger>
            <Tabs.Trigger value="faq" className={triggerClass}>FAQ</Tabs.Trigger>
          </Tabs.List>

          {(initialTab === 'research-lab' || hasSwitched) && (
            <Tabs.Content value="research-lab" forceMount className={panelClass}>
              <ErrorBoundary label="Collection">
                <CollectionLab active={activeTab === 'research-lab'} />
              </ErrorBoundary>
            </Tabs.Content>
          )}
          {(initialTab === 'faq' || hasSwitched) && (
            <Tabs.Content value="faq" forceMount className={panelClass}>
              <ErrorBoundary label="FAQ"><FAQ /></ErrorBoundary>
            </Tabs.Content>
          )}
        </Tabs.Root>
      </div>
    </div>
  )
}
