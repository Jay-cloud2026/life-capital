import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'

// Actual installed Safari via Apple's driver, not Playwright's WebKit build.
// Read-only smoke: no storage reset, form entry, screenshots or financial data logging.
const target = new URL(process.env.SAFARI_TEST_URL ?? 'http://127.0.0.1:5173')
if (target.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(target.hostname)) throw new Error('실제 Safari 검증은 로컬 앱 주소만 허용합니다.')
const probe = createServer()
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve))
const port = probe.address().port
await new Promise(resolve => probe.close(resolve))
const driver = spawn('/usr/bin/safaridriver', ['-p', String(port)], { stdio: 'ignore' })
let driverFailed = false
driver.on('error', () => { driverFailed = true })
const root = `http://127.0.0.1:${port}`
let session
let stage = '드라이버 준비'
async function command(path, body, method = 'POST') {
  const response = await fetch(root + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(25000) })
  const data = await response.json()
  if (!response.ok || data.value?.error) {
    if (/remote automation|allow remote|automation.*disabled/i.test(data.value?.message ?? '')) throw new Error('Safari의 원격 자동화 허용이 꺼져 있습니다. 시스템 권한을 자동 변경하지 않았습니다.')
    throw new Error(`Safari WebDriver ${response.status}: ${data.value?.error ?? '요청 실패'}`)
  }
  return data.value
}
try {
  // Bound readiness check for the child driver; this is not a task-completion poll.
  let ready = false
  for (let attempt = 0; attempt < 40; attempt++) {
    if (driverFailed || driver.exitCode !== null) throw new Error('이 Mac에서 safaridriver를 실행하지 못했습니다.')
    try { await command('/status', undefined, 'GET'); ready = true; break }
    catch { await new Promise(resolve => setTimeout(resolve, 100)) }
  }
  if (!ready) throw new Error('Safari 드라이버 시작 시간 초과')
  stage = '실제 Safari 세션 시작'
  const created = await command('/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })
  session = created.sessionId
  stage = '로컬 앱 탐색'
  await command(`/session/${session}/url`, { url: target.href })
  stage = '실제 Safari 렌더링 확인'
  const result = await command(`/session/${session}/execute/async`, {
    script: `
      const done = arguments[arguments.length - 1];
      let finished = false;
      const finish = value => { if (!finished) { finished = true; observer.disconnect(); clearTimeout(timer); done(value); } };
      const check = () => {
        if (!document.querySelector('.page-heading h1')) return;
        finish({ title: document.title, navigationCount: document.querySelectorAll('nav button').length,
          withinViewport: document.documentElement.scrollWidth <= innerWidth,
          hasErrorScreen: !!document.querySelector('.error-boundary') });
      };
      const observer = new MutationObserver(check);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      const timer = setTimeout(() => finish({ timeout: true }), 15000);
      check();
    `,
    args: [],
  })
  assert.equal(result.timeout, undefined, '실제 Safari 앱 렌더링 시간 초과')
  assert.match(result.title, /LIFE CAPITAL/i)
  assert.ok(result.navigationCount > 0, '탐색 메뉴 없음')
  assert.equal(result.withinViewport, true, '가로 레이아웃 넘침')
  assert.equal(result.hasErrorScreen, false, '앱 오류 화면')
  console.log(`실제 Safari ${created.capabilities.browserVersion ?? ''}: 로컬 앱 로딩·메뉴·가로 레이아웃 읽기 전용 smoke 통과`)
} catch (error) {
  console.error(`${stage}: ${error instanceof Error ? error.message : '실제 Safari 검증 실패'}`)
  process.exitCode = 1
} finally {
  if (session) { try { await command(`/session/${session}`, undefined, 'DELETE') } catch {} }
  driver.kill('SIGTERM')
}
