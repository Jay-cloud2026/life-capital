import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { exactMoney, money } from '../lib/format'

export default function ProjectionChart({ points, loan = false }: {
  points: { month: string; netWorth?: number; realNetWorth?: number; debt: number; cumulativeInterest?: number }[]; loan?: boolean
}) {
  return <ResponsiveContainer width="100%" height="100%" minWidth={0}>
    <LineChart data={points} margin={{ top: 20, right: 18, bottom: 10, left: 5 }} accessibilityLayer>
      <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
      <XAxis dataKey="month" tickFormatter={v => String(v).slice(0, 7)} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} minTickGap={55} tickMargin={12} />
      <YAxis tickFormatter={v => money(v).replace(' 원', '')} width={78} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 10 }} domain={['auto', 'auto']} />
      <Tooltip content={({ active, payload, label }) => active && payload?.length ? <div className="chart-tooltip"><span>{label} 예상</span>{payload.map(p => <strong key={String(p.dataKey)} style={{ color: p.color }}>{p.name}: {exactMoney(Number(p.value))}</strong>)}</div> : null} />
      <Legend wrapperStyle={{ fontSize: 10, paddingTop: 15 }} />
      {!loan && <Line dataKey="netWorth" name="명목 순자산" stroke="var(--chart-primary)" strokeWidth={2.3} dot={false} isAnimationActive={false} />}
      {!loan && <Line dataKey="realNetWorth" name="실질 순자산" stroke="var(--chart-secondary)" strokeWidth={1.8} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
      <Line dataKey="debt" name="대출 잔액" stroke="var(--chart-debt)" strokeWidth={1.8} dot={false} isAnimationActive={false} />
      {points.some(point => point.cumulativeInterest !== undefined) && <Line dataKey="cumulativeInterest" name="누적 이자" stroke="var(--chart-tertiary)" strokeDasharray="3 3" dot={false} isAnimationActive={false} />}
    </LineChart>
  </ResponsiveContainer>
}
