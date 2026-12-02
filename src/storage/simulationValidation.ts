import type { LifeEvent, Scenario, SimulationBase, SimulationData } from '../domain/simulation'
import { parseFinance } from './financeValidation'
import { validMonth } from './financeValidation'
import { parseProfile } from './profileValidation'
import { parseEconomy, parseWealth } from './wealthValidation'
import { createHousing } from '../domain/housing'
import { createAnalysis } from '../domain/analysis'
import { parseHousing } from './housingValidation'
import { parseHousingAssumptions, parseTransactions } from './transactionValidation'
import { createMonteCarlo } from '../domain/monteCarlo'
import { parseHistory } from './historyValidation'

function obj(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('시뮬레이션 구조가 올바르지 않습니다.')
  return raw as Record<string, unknown>
}
function text(raw: unknown, max = 100): string {
  if (typeof raw !== 'string' || raw.length > max) throw new Error('시뮬레이션 텍스트를 확인하세요.')
  return raw
}
function num(raw: unknown, min = 0, max = 1e14, integer = true): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max || integer && !Number.isSafeInteger(raw)) throw new Error('시뮬레이션 숫자 범위를 확인하세요.')
  return raw
}
function choice<T extends string>(raw: unknown, options: readonly T[]): T {
  if (!options.includes(raw as T)) throw new Error('시뮬레이션 계산 방식을 확인하세요.')
  return raw as T
}
function month(raw: unknown): string {
  const s = text(raw, 7)
  if (!validMonth(s)) throw new Error('시뮬레이션 기준 월이 올바르지 않습니다.')
  return s
}
function list<T>(raw: unknown, max: number, parse: (r: Record<string, unknown>) => T) {
  if (!Array.isArray(raw) || raw.length > max) throw new Error('시뮬레이션 항목 개수 제한을 초과했습니다.')
  const seen = new Set<string>()
  return raw.map(item => {
    const r = obj(item)
    const id = text(r.id)
    if (!id || seen.has(id)) throw new Error('시뮬레이션 ID가 비어 있거나 중복되었습니다.')
    seen.add(id)
    return parse(r)
  })
}
export function parseEvent(r: Record<string, unknown>): LifeEvent {
  const event: LifeEvent = {
    id: text(r.id), name: text(r.name), category: text(r.category),
    startMonth: month(r.startMonth), endMonth: r.endMonth === null ? null : month(r.endMonth),
    frequency: choice(r.frequency, ['once', 'monthly']), kind: choice(r.kind, ['income', 'expense', 'pauseSalary']),
    direction: choice(r.direction, ['increase', 'decrease']), amount: num(r.amount),
  }
  if (event.endMonth && event.endMonth < event.startMonth) throw new Error('이벤트 종료 월이 시작 월보다 빠릅니다.')
  if (event.kind === 'pauseSalary' && event.frequency !== 'monthly') throw new Error('급여 중단은 기간 이벤트로 설정하세요.')
  return event
}
function parseBase(raw: unknown): SimulationBase {
  const b = obj(raw)
  if (b.liveSources !== undefined && typeof b.liveSources !== 'boolean') throw new Error('비교 기준의 집계 방식을 확인하세요.')
  return { profile: parseProfile(b.profile), finance: parseFinance(b.finance), wealth: parseWealth(b.wealth), events: list(b.events, 500, parseEvent),
    transactions: b.transactions === undefined ? [] : parseTransactions(b.transactions), liveSources: b.liveSources as boolean | undefined,
    ...(b.housingAssumptions === undefined ? {} : { housingAssumptions: parseHousingAssumptions(b.housingAssumptions) }) }
}
function parseScenario(r: Record<string, unknown>): Scenario {
  const a = obj(r.adjustments)
  const housing = a.housing === undefined ? undefined : obj(a.housing)
  const id = text(r.id)
  if (id === 'baseline') throw new Error('기준 시나리오 ID는 예약되어 있습니다.')
  return {
    id, name: text(r.name),
    adjustments: {
      incomeDelta: num(a.incomeDelta, -1e9, 1e9), expenseDelta: num(a.expenseDelta, -1e9, 1e9),
      additionalWorkHours: num(a.additionalWorkHours, 0, 744, false),
      workTypeId: a.workTypeId === null ? null : text(a.workTypeId),
      investmentReturnDelta: num(a.investmentReturnDelta, -100, 100, false),
      extraRepayment: num(a.extraRepayment, 0, 1e9), loanId: a.loanId === null ? null : text(a.loanId),
      ...(a.economy === undefined ? {} : { economy: parseEconomy(a.economy) }),
      ...(a.cashReserve === undefined ? {} : { cashReserve: num(a.cashReserve) }),
      ...(a.allocation === undefined ? {} : { allocation: parseAllocation(a.allocation) }),
      ...(a.events === undefined ? {} : { events: list(a.events, 500, parseEvent) }),
      ...(a.stress === undefined ? {} : { stress: parseStress(a.stress) }),
      ...(housing === undefined ? {} : { housing: { name: text(housing.name), transactions: parseTransactions(housing.transactions),
        ...(housing.assumptions === undefined ? {} : { assumptions: parseHousingAssumptions(housing.assumptions) }) } }),
    },
  }
}
function parseAllocation(value: unknown) {
  const raw = obj(value)
  function split(input: unknown) {
    const row = obj(input)
    const saving = num(row.saving, 0, 100, false)
    const investment = num(row.investment, 0, 100, false)
    const debt = num(row.debt, 0, 100, false)
    if (saving + investment + debt > 100 + 1e-8) throw new Error('저축·투자·상환 비중은 합계 100% 이하여야 합니다.')
    return { saving, investment, debt }
  }
  const id = (value: unknown) => value === null ? null : text(value)
  return { monthly: split(raw.monthly), bonus: split(raw.bonus), depositId: id(raw.depositId), investmentId: id(raw.investmentId), loanId: id(raw.loanId) }
}
export function parseSimulation(raw: unknown): SimulationData {
  const s = obj(raw)
  if (typeof s.applyEvents !== 'boolean') throw new Error('인생 이벤트 적용 여부를 확인하세요.')
  return {
    base: s.base === null ? null : parseBase(s.base),
    housing: s.housing === undefined ? createHousing() : parseHousing(s.housing),
    analysis: s.analysis === undefined ? createAnalysis() : parseAnalysis(s.analysis),
    actualAudits: s.actualAudits === undefined ? [] : list(s.actualAudits, 1200, a => {
      const m = month(a.month)
      if (a.id !== m) throw new Error('실제 원인 분류 ID와 월이 일치해야 합니다.')
      return { id: m, month: m, income: num(a.income, -1e14, 1e14, false), expenses: num(a.expenses, 0, 1e14, false), interest: num(a.interest, 0, 1e14, false), investmentGain: num(a.investmentGain, -1e14, 1e14, false) }
    }),
    scenarios: list(s.scenarios, 20, parseScenario),
    applyEvents: s.applyEvents,
    events: list(s.events, 500, parseEvent),
    goals: list(s.goals, 20, g => ({
      id: text(g.id), name: text(g.name), target: num(g.target), targetMonth: month(g.targetMonth),
      basis: choice(g.basis, ['nominal', 'real']), maxMonthlyIncome: num(g.maxMonthlyIncome, 0, 1e9), priority: num(g.priority, 1, 100),
      ...(g.scenarioId === undefined ? {} : { scenarioId: g.scenarioId === null ? null : text(g.scenarioId) }),
    })),
    snapshots: list(s.snapshots, 10, p => {
      const createdAt = text(p.createdAt, 40)
      if (!Number.isFinite(Date.parse(createdAt))) throw new Error('스냅샷 생성일이 올바르지 않습니다.')
      return {
        id: text(p.id), name: text(p.name), createdAt, engineVersion: text(p.engineVersion, 32), base: parseBase(p.base),
        scenarios: list(p.scenarios, 20, parseScenario),
        monthlyBaseline: p.monthlyBaseline === undefined ? [] : list(p.monthlyBaseline, 1200, r => {
          const m = month(r.month)
          if (r.id !== m) throw new Error('월별 예측 ID와 월이 일치해야 합니다.')
          return { id: m, month: m, openingNetWorth: num(r.openingNetWorth, -1e15, 1e15, false), netWorth: num(r.netWorth, -1e15, 1e15, false), income: num(r.income, -1e14, 1e14, false), expenses: num(r.expenses, 0, 1e14, false), interest: num(r.interest, 0, 1e14, false), investmentGain: num(r.investmentGain, -1e15, 1e15, false) }
        }),
        summaries: list(p.summaries, 21, summary => ({
          id: text(summary.id), netWorth: summary.netWorth === null ? null : num(summary.netWorth, -1e15, 1e15, false),
          completedMonths: num(summary.completedMonths, 0, 1200), stopMonth: summary.stopMonth === null ? null : month(summary.stopMonth),
        })),
      }
    }),
  }
}

function parseAnalysis(raw: unknown) {
  const a = obj(raw)
  const mc = a.monteCarlo === undefined ? null : obj(a.monteCarlo)
  const optional = (v: unknown, min = 0, max = 1e14) => v === null ? null : num(v, min, max, false)
  return {
    monteCarlo: mc === null ? createMonteCarlo() : {
      distribution: mc.distribution === undefined ? 'lognormal' : choice(mc.distribution, ['lognormal', 'bootstrap']),
      bootstrapBlockMonths: mc.bootstrapBlockMonths === undefined ? 12 : num(mc.bootstrapBlockMonths, 1, 1200),
      history: mc.history === undefined || mc.history === null ? null : parseHistory(mc.history),
      distributionVolatility: mc.distributionVolatility === undefined ? null : optional(mc.distributionVolatility, 0, 300),
      expenseVolatility: mc.expenseVolatility === undefined ? null : optional(mc.expenseVolatility, 0, 300),
      regimes: mc.regimes === undefined ? [] : list(mc.regimes, 10, r => ({
        id: text(r.id), name: text(r.name), probability: optional(r.probability, 0, 100),
        distributionTax: optional(r.distributionTax, 0, 100), annualFee: optional(r.annualFee, 0, 100),
        monthlyIncomeDelta: num(r.monthlyIncomeDelta, -1e9, 1e9), monthlyExpenseDelta: num(r.monthlyExpenseDelta, -1e9, 1e9),
        variableRateDelta: num(r.variableRateDelta, -100, 100, false),
      })),
      paths: num(mc.paths, 1, 2000), seed: num(mc.seed, 1, 4294967295),
      investmentVolatility: optional(mc.investmentVolatility, 0, 300),
      propertyVolatility: optional(mc.propertyVolatility, 0, 300),
      correlation: optional(mc.correlation, -1, 1),
      rateVolatility: optional(mc.rateVolatility, 0, 100),
      ratePersistence: optional(mc.ratePersistence, 0, 1),
      sampleBonuses: (() => { if (typeof mc.sampleBonuses !== 'boolean') throw new Error('성과급 확률 설정을 확인하세요.'); return mc.sampleBonuses })(),
    },
    retirementMonth: a.retirementMonth === null ? null : month(a.retirementMonth),
    retirementExpenses: optional(a.retirementExpenses), monthlyPension: optional(a.monthlyPension),
    pensionStartMonth: a.pensionStartMonth === undefined || a.pensionStartMonth === null ? null : month(a.pensionStartMonth),
    withdrawalPercent: optional(a.withdrawalPercent, 0, 100),
    retirementReturnPercent: optional(a.retirementReturnPercent, -100, 100),
    retirementInflationPercent: optional(a.retirementInflationPercent, -50, 100),
    liquidationFeePercent: optional(a.liquidationFeePercent, 0, 100),
    stress: parseStress(a.stress),
  }
}

function parseStress(raw: unknown) {
  const s = obj(raw)
  if (typeof s.bonusCancelled !== 'boolean') throw new Error('성과급 중단 선택값을 확인하세요.')
  return {
    incomePauseMonths: num(s.incomePauseMonths, 0, 1200), bonusCancelled: s.bonusCancelled,
    investmentShockPercent: num(s.investmentShockPercent, -100, 0, false),
    propertyShockPercent: num(s.propertyShockPercent, -100, 0, false),
    loanRateDelta: num(s.loanRateDelta, 0, 100, false), oneOffExpense: num(s.oneOffExpense),
    inflationDelta: num(s.inflationDelta, 0, 100, false), sideIncomeCutPercent: num(s.sideIncomeCutPercent, 0, 100, false),
  }
}
