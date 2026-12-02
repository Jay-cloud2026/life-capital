import { chromium, expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

const bankSlip = [
  ['급여명세서'], ['지급월', '2026-11'], ['기본급', '3000000'], ['총지급액', '3400000'],
  ['성과급', '200000'], ['실수령액', '2980000'], ['주민등록번호', 'TEST-PRIVATE-ID-NOT-REAL'],
]
const xlsx = (rows: string[][]) => Buffer.from(zipSync({
  'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${rows.map((row, index) => `<row r="${index + 1}">${row.map((value, col) =>
    `<c r="${String.fromCharCode(65 + col)}${index + 1}" t="inlineStr"><is><t>${value}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`),
}))

test('onboarding imports confirmed payroll, prevents duplicate records and does not transfer documents', async ({ page }) => {
  const requests: { url: string; method: string }[] = []
  await page.goto('./')
  page.on('request', request => requests.push({ url: request.url(), method: request.method() }))
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const files = [
    { name: 'TEST-PRIVATE-NAME.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx(bankSlip) },
    { name: 'tax-2025.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: xlsx([['근로소득 원천징수영수증'], ['귀속연도', '2025'], ['총급여', '41000000'], ['상여금', '4000000']]) },
    { name: 'tax-2024.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: xlsx([['근로소득 원천징수영수증'], ['귀속연도', '2024'], ['총급여', '40000000'], ['상여금', '2000000']]) },
  ]
  await button('서류로 자동 등록').click()
  await field('급여 서류 첨부').setInputFiles(files)
  await button(/서류 분석/).click()
  await expect(field('1번 지급월')).toHaveValue('2026-11', { timeout: 15_000 })
  await expect(field('1번 실수령액')).toHaveValue('2980000')
  await field('1번 실수령액').fill('2990000')
  await field('월 실수령액 기준에 반영').selectOption({ label: '2026-11 · 2,990,000원' })
  await field('급여 증가율을 미래 자산의 기본 가정으로 반영').check()
  await expect(field('예측에 쓸 연 급여 증가율')).toHaveValue('2.5')
  await field('예측에 쓸 연 급여 증가율').fill('3')
  await field('서류 종류·기간·금액과 반영할 값을 확인했습니다').check()
  await button('확인한 재무정보 반영').click()
  await expect(field('월평균 실수령액')).toHaveValue('2,990,000')
  await button('서류로 자동 등록').click()
  await field('급여 서류 첨부').setInputFiles(files[0])
  await button(/서류 분석/).click()
  await expect(page.getByText('이미 등록했거나 이번에 중복 선택한 서류라 제외했습니다.')).toBeVisible()
  const stored = await page.evaluate(() => localStorage.getItem('life-capital:v4')!)
  expect(stored).not.toMatch(/TEST-PRIVATE-|xlsx|data:application/)
  const user = JSON.parse(stored).user
  expect(user.finance.payroll).toHaveLength(3)
  expect(user.profile.annualSalary).toBeNull()
  expect(user.profile.monthlyTakeHome).toBe(2_990_000)
  expect(user.wealth.projection.salaryGrowthPercent).toBe(3)
  const origin = new URL(page.url()).origin
  expect(requests.filter(request => !request.url.startsWith(`${origin}/`) || request.method !== 'GET')).toEqual([])
})

test('the browser reads a text PDF and two local image formats with no document upload', async ({ page, browserName }) => {
  test.setTimeout(75_000)
  const printer = browserName === 'chromium' ? null : await chromium.launch()
  const source = await (printer ?? page.context().browser()!).newPage()
  const pdf = await (async () => {
    try {
      await source.setContent(`<html lang="ko"><meta charset="utf-8"><body>${['연봉계약서', '계약연도 2026년', '계약 연봉 50,000,000'].map(text => `<p>${text}</p>`).join('')}</body></html>`)
      return await source.pdf()
    } finally { await source.close(); await printer?.close() }
  })()
  await page.goto('./')
  const images = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1000; canvas.height = 580
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1000, 580)
    ctx.fillStyle = '#000'; ctx.font = '40px sans-serif'
    const words = ['급여명세서', '지급월 2026년 10월', '기본급 3,000,000 원', '실수령액 2,800,000 원']
    words.forEach((word, index) => ctx.fillText(word, 80, 100 + 100 * index))
    return [canvas.toDataURL('image/png'), canvas.toDataURL('image/jpeg', 0.95)]
  })
  const requests: { url: string; method: string }[] = []
  page.on('request', request => requests.push({ url: request.url(), method: request.method() }))
  await page.getByRole('button', { name: '서류로 자동 등록', exact: true }).click()
  await page.getByLabel('급여 서류 첨부').setInputFiles([
    { name: 'sample.pdf', mimeType: 'application/pdf', buffer: pdf },
    ...images.map((value, index) => ({ name: `sample.${index ? 'jpg' : 'png'}`, mimeType: index ? 'image/jpeg' : 'image/png',
      buffer: Buffer.from(value.split(',')[1], 'base64') })),
  ])
  await page.getByRole('button', { name: /서류 분석/ }).click()
  await expect(page.getByLabel('1번 계약 연봉', { exact: true })).toHaveValue('50000000', { timeout: 25_000 })
  await expect(page.getByLabel('2번 실수령액', { exact: true })).toHaveValue('2800000', { timeout: 35_000 })
  await expect(page.getByLabel('3번 실수령액', { exact: true })).toHaveValue('2800000', { timeout: 30_000 })
  const origin = new URL(page.url()).origin
  expect(requests.filter(request => !request.url.startsWith(`${origin}/`) || request.method !== 'GET')).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('life-capital:v4') ?? '')).not.toContain('2800000')
})
