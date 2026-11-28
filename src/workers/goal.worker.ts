import { solveGoal } from '../engines/goal'
import type { UserData } from '../domain/types'
import type { Goal } from '../domain/simulation'

self.onmessage = (event: MessageEvent<{ user: UserData; goal: Goal }>) => {
  try { self.postMessage(solveGoal(event.data.user, event.data.goal)) }
  catch { self.postMessage({ status: 'invalid', monthlyIncome: null, projectedNetWorth: null, reason: '계산 중 오류가 발생했습니다. 입력과 계산 기간을 확인하세요.' }) }
}
