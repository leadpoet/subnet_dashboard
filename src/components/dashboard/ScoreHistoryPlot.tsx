import type { ReactElement } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { CompetitionScoreHistoryPoint } from '@/lib/research-lab-competition'

export default function ScoreHistoryPlot({ points, formatDate, tooltip }: {
  points: CompetitionScoreHistoryPoint[]
  formatDate: (timestamp: number) => string
  tooltip: ReactElement
}) {
  const maxScore = Math.max(0, ...points.map((point) => point.score))
  const upperBound = Math.max(5, Math.ceil((maxScore + Math.max(1, maxScore / 10)) / 5) * 5)
  const ticks = [0, upperBound / 2, upperBound]
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 320, height: 180 }}>
      <LineChart data={points} accessibilityLayer margin={{ top: 8, right: 9, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 5" />
        <XAxis dataKey="timestamp" type="number" scale="time" domain={points.length === 1 ? [points[0].timestamp - 43_200_000, points[0].timestamp + 43_200_000] : ['dataMin', 'dataMax']} ticks={historyTicks(points)} tickFormatter={formatDate} stroke="var(--line)" tick={{ fill: 'var(--muted-2)', fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={25} tickMargin={10} />
        <YAxis domain={[0, upperBound]} ticks={ticks} tick={{ fill: 'var(--muted-2)', fontSize: 12 }} tickLine={false} axisLine={false} width={30} tickMargin={8} />
        <Tooltip content={tooltip} cursor={{ stroke: 'var(--line-3)', strokeDasharray: '3 3' }} />
        <Line type="linear" dataKey="score" name="Champion score" stroke="var(--brand)" strokeWidth={2} dot={{ r: 3, fill: 'var(--brand)', stroke: 'none' }} activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}

function historyTicks(points: CompetitionScoreHistoryPoint[]): number[] {
  if (points.length <= 1) return points.map((point) => point.timestamp)
  return [...new Set([points[0].timestamp, points[Math.floor((points.length - 1) / 2)].timestamp, points[points.length - 1].timestamp])]
}
