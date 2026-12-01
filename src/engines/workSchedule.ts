import type { SalarySettings } from '../domain/finance'
import { calculateWork } from './salary'
import { validDate } from '../storage/financeValidation'

export interface WorkSlot { id: string; start: string; end: string; typeId: string | null; breakMinutes: number; fatigue: number }
export interface ScheduleLimits {
  weeklyHours: number; weeklyExtra: number; dailyHours: number; minRestHours: number
  maxConsecutiveDays: number; totalExtraHours: number; fatiguePrice: number
  target: number | null; objective: 'minTime' | 'maxIncome' | 'balanced'
}
export interface SchedulePlan { ids: string[]; hours: number; net: number; fatigue: number; score: number }
export interface ScheduleResult { errors: string[]; plan: SchedulePlan | null; maximumIncome: number; evaluated: number }
const DAY = 1440
export function civilMinutes(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value) || !validDate(value.slice(0, 10))) throw new Error('근무 시작·종료 시각을 확인하세요.')
  const [year, month, date, hour, minute] = value.split(/[-T:]/).map(Number)
  return Date.UTC(year, month - 1, date, hour, minute) / 60000
}
export function optimizeSchedule(settings: SalarySettings, fixed: WorkSlot[], candidates: WorkSlot[], limits: ScheduleLimits): ScheduleResult {
  const result: ScheduleResult = { errors: [], plan: null, maximumIncome: 0, evaluated: 0 }
  if (fixed.length > 100 || candidates.length > 18) return { ...result, errors: ['확정 근무 100개·후보 18개 이하만 정확 탐색합니다.'] }
  if (2 ** candidates.length * (fixed.length + candidates.length + 1) > 8_000_000) return { ...result, errors: ['정확 일정 탐색 연산 한도를 초과했습니다. 확정/후보 슬롯 수를 줄이세요.'] }
  if ([limits.weeklyHours, limits.weeklyExtra, limits.dailyHours, limits.minRestHours, limits.totalExtraHours, limits.fatiguePrice].some(v => !Number.isFinite(v) || v < 0)
    || limits.weeklyHours > 168 || limits.weeklyExtra > 168 || limits.dailyHours > 24 || limits.minRestHours > 48 || limits.totalExtraHours > 744 || limits.fatiguePrice > 1e9
    || !Number.isInteger(limits.maxConsecutiveDays) || limits.maxConsecutiveDays < 1 || limits.maxConsecutiveDays > 31
    || limits.target !== null && (!Number.isFinite(limits.target) || limits.target < 0 || limits.target > 1e14)
    || !['minTime', 'maxIncome', 'balanced'].includes(limits.objective) || limits.objective === 'minTime' && limits.target === null) return { ...result, errors: ['시간·휴식·목표·피로 비용 한도를 확인하세요.'] }
  const ids = new Set<string>()
  type Parsed = WorkSlot & { from: number; to: number; day: number; week: number; hours: number; net: number }
  function parse(slot: WorkSlot, candidate: boolean): Parsed {
    if (!slot.id || ids.has(slot.id)) throw new Error('근무 슬롯 ID가 비어 있거나 중복되었습니다.')
    ids.add(slot.id)
    const from = civilMinutes(slot.start); const to = civilMinutes(slot.end)
    const duration = to - from
    if (duration <= 0 || duration > DAY || !Number.isFinite(slot.breakMinutes) || slot.breakMinutes < 0 || slot.breakMinutes >= duration || !Number.isFinite(slot.fatigue) || slot.fatigue < 0 || slot.fatigue > 100) throw new Error('근무는 24시간 이내이며 휴게시간·피로도를 확인해야 합니다.')
    const hours = (duration - slot.breakMinutes) / 60
    const day = Math.floor(from / DAY)
    const weekday = (new Date(day * DAY * 60000).getUTCDay() + 6) % 7
    const type = settings.workTypes.find(t => t.id === slot.typeId)
    if (candidate && type?.thresholdHours) throw new Error('월 지급 기준시간이 있는 유형은 일정 탐색에서 지원하지 않습니다.')
    const net = candidate && type ? calculateWork(type, hours, settings).net : 0
    if (candidate && (!type || net === null || net <= 0)) throw new Error('후보 근무에는 양수 세후 수당을 계산할 수 있는 유형이 필요합니다.')
    return { ...slot, from, to, day, week: day - weekday, hours, net: net ?? 0 }
  }
  let base: Parsed[]; let options: Parsed[]
  try { base = fixed.map(s => parse(s, false)); options = candidates.map(s => parse(s, true)) }
  catch (e) { return { ...result, errors: [e instanceof Error ? e.message : '일정 입력 오류'] } }
  function valid(slots: Parsed[]) {
    const ordered = [...slots].sort((a, b) => a.from - b.from)
    for (let i = 1; i < ordered.length; i++) if (ordered[i].from < ordered[i - 1].to) return false
    const weeks = new Map<number, { total: number; extra: number }>()
    const days = new Map<number, { hours: number; first: number; last: number }>()
    for (const s of slots) {
      const w = weeks.get(s.week) ?? { total: 0, extra: 0 }
      w.total += s.hours; if (s.typeId !== null) w.extra += s.hours
      weeks.set(s.week, w)
      if (w.total > limits.weeklyHours + 1e-8 || w.extra > limits.weeklyExtra + 1e-8) return false
      const d = days.get(s.day) ?? { hours: 0, first: s.from, last: s.to }
      d.hours += s.hours; d.first = Math.min(d.first, s.from); d.last = Math.max(d.last, s.to)
      if (d.hours > limits.dailyHours + 1e-8) return false
      days.set(s.day, d)
    }
    const orderedDays = [...days.keys()].sort((a, b) => a - b)
    let consecutive = 0
    for (let i = 0; i < orderedDays.length; i++) {
      const day = orderedDays[i]
      consecutive = i > 0 && day === orderedDays[i - 1] + 1 ? consecutive + 1 : 1
      if (consecutive > limits.maxConsecutiveDays) return false
      if (i > 0 && days.get(day)!.first - days.get(orderedDays[i - 1])!.last + 1e-8 < limits.minRestHours * 60) return false
    }
    return true
  }
  if (!valid(base)) return { ...result, errors: ['확정 근무 자체가 입력한 중복·주/일 한도·연속 근무·휴식 조건을 위반합니다. 먼저 확정 일정을 확인하세요.'] }
  const fixedExtra = base.filter(s => s.typeId !== null).reduce((sum, s) => sum + s.hours, 0)
  const budget = Math.min(limits.totalExtraHours, settings.monthlyWorkLimit === null ? 744 : Math.max(0, settings.monthlyWorkLimit - fixedExtra))
  function better(a: SchedulePlan, b: SchedulePlan | null) {
    if (!b) return true
    if (limits.objective === 'minTime' && Math.abs(a.hours - b.hours) > 1e-8) return a.hours < b.hours
    const av = limits.objective === 'balanced' ? a.score : a.net
    const bv = limits.objective === 'balanced' ? b.score : b.net
    if (Math.abs(av - bv) > 1e-8) return av > bv
    if (Math.abs(a.hours - b.hours) > 1e-8) return a.hours < b.hours
    return a.fatigue < b.fatigue
  }
  function visit(index: number, selected: Parsed[], hours: number, net: number, fatigue: number) {
    result.evaluated++
    result.maximumIncome = Math.max(result.maximumIncome, net)
    const plan: SchedulePlan = { ids: selected.map(s => s.id), hours, net, fatigue, score: net - fatigue * limits.fatiguePrice }
    if ((limits.target === null || net + 1e-6 >= limits.target) && better(plan, result.plan)) result.plan = plan
    if (index === options.length) return
    visit(index + 1, selected, hours, net, fatigue)
    const slot = options[index]
    if (hours + slot.hours <= budget + 1e-8 && valid([...base, ...selected, slot])) visit(index + 1, [...selected, slot], hours + slot.hours, net + slot.net, fatigue + slot.hours * slot.fatigue)
  }
  visit(0, [], 0, 0, 0)
  return result
}
