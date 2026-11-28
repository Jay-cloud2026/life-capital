import { runMonteCarlo } from '../engines/monteCarlo'
import type { UserData } from '../domain/types'
self.onmessage = (event: MessageEvent<UserData>) => {
  try {
    const result = runMonteCarlo(event.data, completed => self.postMessage({ type: 'progress', completed }))
    self.postMessage({ type: 'result', result })
  } catch {
    self.postMessage({ type: 'error', message: '확률 경로를 계산하지 못했습니다. 입력 범위와 계산량을 확인하세요.' })
  }
}
