import { solveSharedGoals } from '../engines/multiGoal'
import type { UserData } from '../domain/types'
self.onmessage = (event: MessageEvent<{ user: UserData; maximum: number }>) => {
  try { self.postMessage(solveSharedGoals(event.data.user, event.data.maximum)) }
  catch { self.postMessage({ status: 'invalid', monthlyIncome: null, totalWithdrawals: 0, completedMonths: 0, stopMonth: null, reason: '공유 목표 계산을 실행하지 못했습니다.' }) }
}
