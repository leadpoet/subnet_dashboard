'use client'

import { useEffect } from 'react'
import { ChevronDown } from 'lucide-react'
import { ENROLLMENT_GUIDE, KEY_PRIVACY_NOTICE, SALES_AGENT } from '@/lib/collection'

const FAQ_DATA = [
  {
    id: 'how-it-works', question: 'How do I enroll?',
    answer: 'Use a registered Subnet 71 hotkey and the miner CLI. Register your OpenRouter key with a total spending limit. The same signed enrollment can fund multiple sales experiments. The subnet assigns the work.',
  },
  {
    id: 'keys', question: 'Which OpenRouter keys do I need?',
    answer: `Create a dedicated, funded OpenRouter API key and a read-only management key in the same workspace. Enter both through the miner CLI. The gateway uses the management key to verify ownership and settings, and stores the funding key encrypted.\n\n${KEY_PRIVACY_NOTICE}`,
  },
  {
    id: 'spending', question: 'How do I limit or stop spending?',
    answer: 'Set a total spending limit for the enrollment. Settled charges and unresolved reservations consume it. Your limit does not reset each day. Your private miner statement shows assignments, charges and outstanding reservations. Revoke the enrollment in the CLI to stop new assignments.',
  },
  {
    id: 'fulfillment', question: 'What data does a run produce?',
    answer: 'Our public agent runs an assigned sales workflow. In a research task it searches a simulated company archive, checks dated sources and cites evidence for its qualification decision. We retain the prompts, responses, reasoning the model exposes, tool calls and results, and the final outcome. Failed runs can also provide training examples.',
  },
  {
    id: 'incentives', question: 'How are rewards calculated?',
    answer: 'Under the new funding terms, your reward target is 1.3 times the settled cost of your eligible provider calls for a verified complete run. This includes OpenRouter and, for authorized live research, Deepline. Previously assigned jobs keep their recorded rate. To keep funding new work after the switch, use collection-topup to sign the new terms and choose the total budget you still want to authorize. Both correct and incorrect decisions qualify. Incomplete or unverifiable work can use credits without earning a reward. If eligible targets exceed the available emissions, they scale proportionally. Validator votes and token prices affect what you receive.',
  },
]

const FAQ_SCHEMA_JSON = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQ_DATA.map(({ question, answer }) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: { '@type': 'Answer', text: answer.replace(/\n\n/g, ' ') },
  })),
})

const links = [
  ['Miner guide', ENROLLMENT_GUIDE],
  ['Public sales agent', SALES_AGENT],
  ['GitHub', 'https://github.com/leadpoet/leadpoet'],
  ['Discord', 'https://discord.gg/dVxQZmJwxB'],
] as const

export function FAQ() {
  useEffect(() => {
    function openLinkedAnswer() {
      // Older browsers can target the answer without expanding its disclosure.
      const row = document.querySelector('details[name="faq"] > :target')?.parentElement
      if (row instanceof HTMLDetailsElement && !row.open) {
        row.open = true
        row.scrollIntoView({ block: 'center' })
      }
    }
    openLinkedAnswer()
    window.addEventListener('hashchange', openLinkedAnswer)
    return () => window.removeEventListener('hashchange', openLinkedAnswer)
  }, [])

  return (
    <div className="w-full">
      {/* Structured data for SEO (Google FAQPage rich snippet) */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: FAQ_SCHEMA_JSON }}
      />

      <div className="py-7 md:py-9">
        <h1 className="font-display text-[28px] font-medium tracking-[-0.04em] text-[var(--white)] md:text-[36px]">
          Frequently asked questions
        </h1>
      </div>

      <div className="grid lg:grid-cols-[1fr_280px] gap-6 lg:gap-8">
        <div className="overflow-hidden border-y border-[var(--line)] divide-y divide-[var(--line)]">
          {FAQ_DATA.map((item) => (
            <details key={item.id} id={`faq-row-${item.id}`} name="faq" className="group">
              <summary className="hover-bg-warm flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 text-[14px] leading-snug text-[var(--platinum)] group-open:bg-[rgba(232,240,255,0.03)] group-open:font-medium group-open:text-[var(--white)] [&::-webkit-details-marker]:hidden">
                <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[rgba(236,234,230,0.04)] group-open:bg-[rgba(232,240,255,0.1)]">
                  <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 group-open:rotate-180" />
                </span>
                {item.question}
              </summary>
              <div id={item.id} className="scroll-mt-24 space-y-2.5 pb-4 pl-[2.65rem] pr-4 pt-1">
                {item.answer.split(/\n\n+/).map((paragraph) => (
                  <p key={paragraph} className="text-[14px] leading-relaxed text-[var(--muted)]">{paragraph}</p>
                ))}
              </div>
            </details>
          ))}
        </div>

        <aside>
          <nav aria-label="Subnet 71 links" className="border-t border-[var(--line)] pt-4 lg:border-t-0 lg:border-l lg:pl-6">
            <h2 className="mb-3 px-4 text-[12px] text-[var(--muted)]">Explore Subnet 71</h2>
            {links.map(([label, href]) => (
              <a key={href} href={href} target="_blank" rel="noopener noreferrer"
                className="block truncate px-4 py-2.5 font-mono text-[12px] text-[var(--platinum)] hover:text-[var(--white)] hover-bg-warm transition-colors">
                {label}
              </a>
            ))}
          </nav>
        </aside>
      </div>
    </div>
  )
}
