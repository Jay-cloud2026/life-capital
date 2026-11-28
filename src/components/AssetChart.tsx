import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { AssetRecord } from '../domain/types'
import { exactMoney, money, monthLabel } from '../lib/format'

export default function AssetChart({ records }: { records: AssetRecord[] }) {
  const data = [...records].sort((a, b) => a.month.localeCompare(b.month)).map(r => ({
    month: r.month, netWorth: r.assets - r.debt,
  }))
  return <ResponsiveContainer width="100%" height="100%" minWidth={0}>
    <AreaChart data={data} margin={{ top: 20, right: 15, bottom: 0, left: 0 }} accessibilityLayer>
      <defs><linearGradient id="asset-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#3d6cf5" stopOpacity={0.13} />
        <stop offset="100%" stopColor="#3d6cf5" stopOpacity={0.01} />
      </linearGradient></defs>
      <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
      <XAxis dataKey="month" tickFormatter={monthLabel} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} tickMargin={12} minTickGap={30} />
      <YAxis tickFormatter={v => money(v).replace(' 원', '')} width={74} axisLine={false} tickLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }} tickCount={5} domain={['auto', 'auto']} />
      <Tooltip
        content={({ active, payload, label }) => active && payload?.length ? <div className="chart-tooltip"><span>{label} 기록</span><strong>{exactMoney(Number(payload[0].value))}</strong></div> : null}
      />
      <Area type="monotone" dataKey="netWorth" name="순자산" stroke="#3d6cf5" strokeWidth={2.5} fill="url(#asset-fill)" dot={data.length === 1 ? { r: 5 } : false} activeDot={{ r: 5, strokeWidth: 3, stroke: 'var(--surface)' }} isAnimationActive={false} />
    </AreaChart>
  </ResponsiveContainer>
}
