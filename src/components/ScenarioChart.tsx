import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { exactMoney, money } from '../lib/format'

export default function ScenarioChart({ series, observed = false }: { observed?: boolean; series: { id: string; name: string; rows: { month: string; netWorth: number }[] }[] }) {
  const months = [...new Set(series.flatMap(s => s.rows.filter((_, i) => s.rows.length <= 24 || i === 0 || i % 12 === 11 || i === s.rows.length - 1).map(r => r.month)))].sort()
  const data = months.map(month => {
    const point: Record<string, string | number | null> = { month }
    for (const s of series) point[s.id] = s.rows.find(r => r.month === month)?.netWorth ?? null
    return point
  })
  const colors = ['var(--chart-primary)', 'var(--chart-secondary)', 'var(--chart-debt)', 'var(--chart-tertiary)', 'var(--muted)']
  return <ResponsiveContainer width="100%" height="100%" minWidth={0}><LineChart data={data} margin={{ top: 15, right: 15, bottom: 10, left: 5 }} accessibilityLayer><CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} /><XAxis dataKey="month" tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={50} /><YAxis width={78} tickFormatter={v => money(v).replace(' 원', '')} tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} domain={['auto', 'auto']} /><Tooltip content={({ active, payload, label }) => active && payload?.length ? <div className="chart-tooltip"><span>{label} {observed ? '실거래' : '예상'}</span>{payload.map(p => <strong key={String(p.dataKey)} style={{ color: p.color }}>{p.name}: {exactMoney(Number(p.value))}</strong>)}</div> : null} /><Legend wrapperStyle={{ fontSize: 10, paddingTop: 15 }} />{series.map((s, i) => <Line key={s.id} dataKey={s.id} name={s.name} stroke={colors[i % colors.length]} strokeDasharray={i >= colors.length ? '5 4' : undefined} dot={observed || data.length === 1} connectNulls={false} strokeWidth={2} isAnimationActive={false} />)}</LineChart></ResponsiveContainer>
}
