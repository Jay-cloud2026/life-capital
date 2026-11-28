import type { UserData } from '../domain/types'
import { goalFrontier, planByPriority } from '../engines/goalPlanning'
self.onmessage = (event: MessageEvent<{ user: UserData; maximum: number; mode: 'priority' | 'frontier' }>) => {
  try {
    const { user, maximum, mode } = event.data
    const result = mode === 'priority' ? planByPriority(user, maximum) : goalFrontier(user, maximum, (done, total) => self.postMessage({ type: 'progress', done, total }))
    self.postMessage({ type: 'result', result })
  } catch { self.postMessage({ type: 'result', result: { errors: ['목표 계획 계산을 실행하지 못했습니다.'], selected: null, deferred: [], frontier: [], evaluated: 0 } }) }
}
