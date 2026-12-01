import type { SalarySettings } from '../domain/finance'
import { calculateWork } from './salary'

export interface WorkCapacity { typeId: string; hours: number }
export interface WorkAllocation { typeId: string; hours: number; net: number }
/** Minimum time at constant entered net hourly rates; no claim of legal scheduling feasibility. */
export function optimizeWork(settings: SalarySettings, capacities: WorkCapacity[], totalHours: number, target: number | null) {
  const errors: string[] = []
  if (!Number.isFinite(totalHours) || totalHours < 0 || totalHours > 744 || target !== null && (!Number.isFinite(target) || target < 0)) errors.push('시간 한도·목표 금액을 확인하세요.')
  const seen = new Set<string>()
  const choices = capacities.map(c => {
    if (seen.has(c.typeId) || !Number.isFinite(c.hours) || c.hours < 0 || c.hours > 744) errors.push('유형별 시간 한도·중복을 확인하세요.')
    seen.add(c.typeId)
    const type = settings.workTypes.find(t => t.id === c.typeId)
    if (c.hours > 0 && type?.thresholdHours) errors.push(`${type.name}: 월 지급 기준시간이 있는 유형은 시간 배분 도구에서 지원하지 않습니다.`)
    const rate = type ? calculateWork(type, 1, settings).net : null
    if (c.hours > 0 && (rate === null || rate <= 0)) errors.push(`${type?.name ?? c.typeId}: 양수 세후 시급이 필요합니다.`)
    return { ...c, rate: rate ?? 0 }
  }).sort((a, b) => b.rate - a.rate || a.typeId.localeCompare(b.typeId))
  if (errors.length) return { errors, allocations: [] as WorkAllocation[], hours: 0, net: 0, shortfall: target, reached: false }
  let remaining = totalHours
  let net = 0
  const allocations: WorkAllocation[] = []
  for (const c of choices) {
    if (c.hours <= 0 || remaining < 0.01 || target !== null && net >= target) continue
    const needed = target === null ? remaining : Math.ceil(Math.max(0, target - net) / c.rate * 100 - 1e-9) / 100
    const hours = Math.min(Math.floor((Math.min(remaining, c.hours) + 1e-9) * 100) / 100, needed)
    if (hours <= 0) continue
    allocations.push({ typeId: c.typeId, hours, net: hours * c.rate })
    net += hours * c.rate; remaining -= hours
  }
  return { errors, allocations, hours: allocations.reduce((sum, a) => sum + a.hours, 0), net, shortfall: target === null ? null : Math.max(0, target - net), reached: target === null || net + 1e-6 >= target }
}
