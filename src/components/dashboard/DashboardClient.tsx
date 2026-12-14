'use client'

import { useCallback, useEffect, useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import Link from 'next/link'
import { FAQ } from './FAQ'
import { CollectionLab } from './CollectionLab'
import { ErrorBoundary } from '@/components/shared/ErrorBoundary'
import { cn } from '@/lib/utils'
import {
  getDashboardTabs,
  normalizeDashboardTab,
  type DashboardTabKey,
} from '@/lib/dashboard-tabs'

export function DashboardClient() {
  const visibleTabs = getDashboardTabs()
  const [activeTab, setActiveTab] = useState<DashboardTabKey>('research-lab')
  const [faqVisited, setFaqVisited] = useState(false)

  const activateTab = useCallback((tab: DashboardTabKey) => {
    if (tab === 'faq') setFaqVisited(true)
    setActiveTab(tab)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const tab = params.get('tab')
    if (tab) activateTab(normalizeDashboardTab(tab, visibleTabs))
    if (params.has('tab')) {
      params.delete('tab')
      const query = params.toString()
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
      )
    }
  }, [activateTab, visibleTabs])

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

        <Tabs
          value={activeTab}
          onValueChange={(value) => activateTab(normalizeDashboardTab(value, visibleTabs))}
          className="gap-0"
        >
          <TabsList className="flex w-full justify-start gap-8 sm:gap-10 overflow-x-auto no-scrollbar rounded-none border-0 border-b border-[var(--line)] bg-transparent h-auto p-0">
            <DashboardTabTrigger value="research-lab" label="Collection" />
            <DashboardTabTrigger value="faq" label="FAQ" />
          </TabsList>

          <TabsContent value="research-lab" keepMounted className="data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:duration-300">
            <ErrorBoundary label="Collection">
              <CollectionLab active={activeTab === 'research-lab'} />
            </ErrorBoundary>
          </TabsContent>
          {faqVisited && (
            <TabsContent value="faq" keepMounted className="data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:duration-300">
              <ErrorBoundary label="FAQ"><FAQ /></ErrorBoundary>
            </TabsContent>
          )}
        </Tabs>
      </div>
    </div>
  )
}

function DashboardTabTrigger({
  value,
  label,
}: {
  value: DashboardTabKey
  label: string
}) {
  return (
    <TabsTrigger
      value={value}
      className={cn(
        'relative flex-none inline-flex items-center justify-center rounded-none border-0 bg-transparent',
        'h-10 px-1 text-[14px] whitespace-nowrap transition-colors duration-200',
        'text-[var(--muted-2)] dark:text-[var(--muted-2)] hover:bg-transparent',
        'hover:text-[var(--platinum)] dark:hover:text-[var(--platinum)]',
        'focus:outline-none focus-visible:text-[var(--platinum)]',
        'data-[state=active]:bg-transparent dark:data-[state=active]:bg-transparent',
        'data-[state=active]:text-[var(--white)] dark:data-[state=active]:text-[var(--white)]',
        'data-[state=active]:shadow-none data-[state=active]:border-transparent dark:data-[state=active]:border-transparent',
      )}
    >
      {label}
    </TabsTrigger>
  )
}
