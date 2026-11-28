import type { SalarySettings } from '../domain/finance'
import { optimizeSchedule, type ScheduleLimits, type WorkSlot } from '../engines/workSchedule'
self.onmessage = (e: MessageEvent<{ settings: SalarySettings; fixed: WorkSlot[]; candidates: WorkSlot[]; limits: ScheduleLimits }>) => {
  try { self.postMessage(optimizeSchedule(e.data.settings, e.data.fixed, e.data.candidates, e.data.limits)) }
  catch { self.postMessage({ errors: ['일정 탐색을 실행하지 못했습니다.'], plan: null, maximumIncome: 0, evaluated: 0 }) }
}
