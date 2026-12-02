import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import {
  ArrowDownLeft, ArrowRight, BarChart3, BriefcaseBusiness, Building2,
  CalendarDays, Check, ChevronRight, CircleHelp, Clock3, CreditCard, Download, Eye,
  EyeOff, Flag, FlaskConical, Home, Landmark, Layers3, Menu, Moon, Plus, Settings2,
   ShieldCheck, SlidersHorizontal, Sun, Target, TrendingUp, Upload, UserRound, Wallet, X,
} from 'lucide-react'
import { createDemoData, createEmptyState } from './domain/defaults'
import type { AssetRecord, Profile, StoredState, Theme } from './domain/types'
import type { FinanceData } from './domain/finance'
import type { PayrollImportChanges } from './domain/payroll'
import type { Apartment } from './domain/housing'
import type { HousingStrategy } from './domain/transactions'
import { assetBucket, createWealth, type WealthData } from './domain/wealth'
import { createSimulation, type SimulationData } from './domain/simulation'
import { projectCurrent } from './engines/projection'
import { financialOverview, ledgerFinance, usesExpenseItems, usesRegisteredLoans } from './engines/financialLedger'
import type { OwnedPropertySeed } from './domain/ownedProperty'
import { money } from './lib/format'
import { STORAGE_KEY, LEGACY_STORAGE_KEY, PREVIOUS_STORAGE_KEY, WEALTH_STORAGE_KEY, loadState, parseBackup, saveState, serializeBackup } from './storage/store'
import { parseFinance } from './storage/financeValidation'
import { parseWealth } from './storage/wealthValidation'
import { parseSimulation } from './storage/simulationValidation'
import { Modal } from './components/Modal'
import { NumberInput, ProfileForm } from './components/ProfileForm'
import { newId } from './components/FinanceFields'
import { BrandLoading } from './components/BrandLoading'

const AssetChart = lazy(() => import('./components/AssetChart'))
const SalaryPage = lazy(() => import('./pages/SalaryPage'))
const SmartImportPanel = lazy(() => import('./pages/SmartImportPanel'))
const CashFlowPage = lazy(() => import('./pages/CashFlowPage'))
const AssetsPage = lazy(() => import('./pages/AssetsPage'))
const LoansPage = lazy(() => import('./pages/LoansPage'))
const ProjectionPage = lazy(() => import('./pages/ProjectionPage'))
const ScenariosPage = lazy(() => import('./pages/ScenariosPage'))
const GoalsPage = lazy(() => import('./pages/GoalsPage'))
const TimelinePage = lazy(() => import('./pages/TimelinePage'))
const RealEstatePage = lazy(() => import('./pages/RealEstatePage'))
const AnalysisPage = lazy(() => import('./pages/AnalysisPage'))
const EncryptedBackupPanel = lazy(() => import('./components/EncryptedBackupPanel'))
const PropertyConnectionPanel = lazy(() => import('./pages/PropertyConnectionPanel'))
const OwnedPropertiesPage = lazy(() => import('./pages/OwnedPropertiesPage'))
const implementedPages = new Set(['home', 'salary', 'cashflow', 'assets', 'loans', 'projection', 'scenarios', 'goals', 'timeline', 'market', 'apartments', 'owned', 'housing', 'freedom', 'records', 'settings'])
type Icon = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>
type Page = { id: string; title: string; icon: Icon; phase: number; description: string }
const groups: { title: string; pages: Page[] }[] = [
  { title: 'OVERVIEW', pages: [
    { id: 'home', title: '홈 대시보드', icon: Home, phase: 1, description: '' },
  ] },
  { title: 'MY FINANCE', pages: [
    { id: 'salary', title: '급여 및 근무', icon: BriefcaseBusiness, phase: 2, description: '수정 가능한 급여 규칙과 잔업·특근, 성과급을 연결합니다.' },
    { id: 'cashflow', title: '수입 및 지출', icon: ArrowDownLeft, phase: 2, description: '실제 기록과 예상 현금흐름을 구분하여 월별 수입과 지출을 관리합니다.' },
    { id: 'assets', title: '자산 및 투자', icon: Wallet, phase: 3, description: '투자 원금과 수익을 분리하고, 자산별 유동성과 인출 조건을 관리합니다.' },
    { id: 'loans', title: '대출 및 부채', icon: CreditCard, phase: 3, description: '대출별 상환 스케줄과 중도상환 전략을 비교합니다.' },
  ] },
  { title: 'REAL ESTATE', pages: [
    { id: 'market', title: '부동산 시장', icon: BarChart3, phase: 5, description: '지역과 계약 월별로 아파트 실거래를 확인하고, 관심 단지의 가격을 재무 계획에 반영합니다.' },
    { id: 'apartments', title: '관심 아파트', icon: Building2, phase: 5, description: '단지와 전용면적별 실거래를 구분해 관심 아파트를 관리합니다.' },
    { id: 'owned', title: '보유 부동산', icon: Building2, phase: 5, description: '실제 보유 부동산의 평가액, 대출과 임대 현금흐름을 관리합니다.' },
    { id: 'housing', title: '주택 구매 시뮬레이션', icon: Landmark, phase: 5, description: '가용 자기자본, 대출 한도, 거래 비용, 상환 능력을 함께 계산합니다.' },
  ] },
  { title: 'SIMULATION', pages: [
    { id: 'projection', title: '미래 자산', icon: TrendingUp, phase: 3, description: '월 단위 중앙 계산 엔진으로 명목 자산과 실질 구매력을 계산합니다.' },
    { id: 'scenarios', title: '시나리오 비교', icon: Layers3, phase: 4, description: '같은 시작 자산과 기간에서 근무·투자·소비 전략을 비교합니다.' },
    { id: 'goals', title: '목표 자산', icon: Target, phase: 4, description: '목표 날짜까지 필요한 저축액과 추가 소득, 추가 근무시간을 역산합니다.' },
    { id: 'timeline', title: '인생 타임라인', icon: CalendarDays, phase: 4, description: '승진, 이직, 결혼, 주택 구매 등 인생 이벤트를 미래 현금흐름에 반영합니다.' },
    { id: 'freedom', title: '경제적 자유', icon: Flag, phase: 6, description: '은퇴 후 생활비와 연금, 인출률에 따른 자산 유지 기간을 계산합니다.' },
  ] },
  { title: 'SYSTEM', pages: [
    { id: 'records', title: '실제 기록', icon: Clock3, phase: 1, description: '' },
    { id: 'settings', title: '설정', icon: Settings2, phase: 1, description: '' },
  ] },
]
const pages = groups.flatMap(group => group.pages)
const mobileQuery = '(max-width: 760px), (max-width: 950px) and (pointer: coarse)'
const mobilePages = [
  { id: 'home', label: '홈', icon: Home },
  { id: 'assets', label: '재무', icon: Wallet },
  { id: 'market', label: '부동산', icon: Building2 },
  { id: 'projection', label: '미래', icon: TrendingUp },
]
function localMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export default function App() {
  const [loaded] = useState(loadState)
  const [state, setState] = useState<StoredState>(loaded.state)
  const knownStorage = useRef(loaded.revision)
  const [storageBlocked, setStorageBlocked] = useState(Boolean(loaded.error))
  const [storageError, setStorageError] = useState<string | null>(loaded.error)
  const [demo, setDemo] = useState(false)
  const [demoData, setDemoData] = useState(createDemoData)
  const [pageId, setPageId] = useState('home')
  const [ownedSeed, setOwnedSeed] = useState<OwnedPropertySeed | null>(null)
  const [marketSearch, setMarketSearch] = useState<Apartment>()
  const [upgrade, setUpgrade] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [desktopOpen, setDesktopOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [importingPayroll, setImportingPayroll] = useState(false)
  const [onboarding, setOnboarding] = useState(!loaded.state.user.onboardingDismissed && !loaded.error)
  const [confirm, setConfirm] = useState<'reset' | 'restore' | null>(null)
  const [pendingRestore, setPendingRestore] = useState<StoredState | null>(null)
  const [toast, setToast] = useState('')
  const [range, setRange] = useState('all')
  const [recordOpen, setRecordOpen] = useState(false)
  const [recordDraft, setRecordDraft] = useState<{ month: string; assets: number | null; debt: number | null }>({ month: localMonth(), assets: null, debt: null })
  const fileRef = useRef<HTMLInputElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const selectedUser = demo ? demoData : state.user
  // Supports a page that remained open through a development hot update.
  const user = selectedUser.wealth && selectedUser.simulation?.housing?.strategies && selectedUser.simulation?.analysis?.monteCarlo ? selectedUser : {
    ...selectedUser, wealth: selectedUser.wealth ?? createWealth(),
    simulation: {
      ...createSimulation(), ...selectedUser.simulation,
      housing: { ...createSimulation().housing, ...selectedUser.simulation?.housing },
      analysis: { ...createSimulation().analysis, ...selectedUser.simulation?.analysis },
    },
  }
  const p = user.profile
  const currentMonth = localMonth()
  const summary = useMemo(() => financialOverview(user, currentMonth), [user, currentMonth])
  const balanceProfile = summary.balance
  const { budget } = summary
  const deposits = user.wealth.accounts.filter(account => account.kind === 'deposit').reduce((total, account) => total + account.value, 0)
  const leaseDeposits = user.wealth.accounts.filter(account => account.kind === 'leaseDeposit').reduce((total, account) => total + account.value, 0)
  const composition = [
    { label: summary.registered.has('cash') ? '현금' : '현금·예적금 요약', value: summary.cash, color: 'var(--chart-primary)', page: 'assets' },
    ...(summary.registered.has('cash') ? [{ label: '예적금', value: deposits, color: 'var(--chart-secondary)', page: 'assets' }] : []),
    { label: '금융투자', value: balanceProfile.investments, color: 'var(--chart-tertiary)', page: 'assets' },
    { label: '연금', value: balanceProfile.pension, color: 'var(--chart-debt)', page: 'assets' },
    { label: summary.registered.has('realEstate') ? '보유 부동산' : '부동산·보증금 요약',
      value: balanceProfile.realEstate === null ? null : balanceProfile.realEstate - leaseDeposits, color: 'var(--chart-quaternary)', page: 'owned' },
    ...(summary.registered.has('realEstate') ? [{ label: '내가 낸 임차 보증금', value: leaseDeposits, color: 'var(--muted)', page: 'assets' }] : []),
  ]
  const projection = useMemo(() => pageId === 'home' ? projectCurrent(user) : null, [user, pageId])
  const targetReached = p.targetAssets === null ? null : projection?.rows.find(row => row.netWorth >= p.targetAssets!)
  const privacy = state.preferences.privacy
  const fmt = (value: number | null) => money(value, privacy)
  const currentPage = pages.find(page => page.id === pageId)!
  const currentGroup = groups.find(group => group.pages.includes(currentPage))!
  const today = new Date()
  const sortedRecords = [...user.records].sort((a, b) => a.month.localeCompare(b.month))
  const visibleRecords = sortedRecords.filter(record => {
    if (range === 'all') return true
    const date = new Date(today.getFullYear(), today.getMonth() - (range === '6' ? 5 : 11), 1)
    const cutoff = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    return record.month >= cutoff && record.month <= currentMonth
  })
  const update = (fn: (previous: StoredState) => StoredState) => setState(previous => ({
    ...fn(previous), version: 4, updatedAt: new Date().toISOString(),
  }))
  useEffect(() => {
    if (state.version !== 4 || !state.user.simulation?.housing?.strategies || !state.user.simulation?.analysis?.monteCarlo) setState(parseBackup(JSON.stringify(state)))
  }, [state])
  useEffect(() => {
    if (storageBlocked) return
    // Reading an existing current-version document is not a user edit.
    // Avoid an unnecessary mount write racing an edit from an already-open tab.
    if (state === loaded.state && loaded.revision !== null) return
    try {
      const current = localStorage.getItem(STORAGE_KEY)
      const text = JSON.stringify(state)
      // Check before EACH write as storage events may arrive after mount effects.
      if (current !== knownStorage.current && current !== text) {
        setStorageBlocked(true)
        setStorageError('다른 탭에서 저장 데이터가 변경되어 덮어쓰기 방지를 위해 자동 저장을 중지했습니다. 현재 내용을 백업한 뒤 새로고침해 주세요.')
        return
      }
      saveState(state); knownStorage.current = text; setStorageError(null)
    }
    catch { setStorageError('자동 저장에 실패했습니다. 저장 공간·브라우저 권한을 확인하고 백업을 내려받으세요.') }
  }, [state, storageBlocked, loaded])
  useEffect(() => {
    function changed(event: StorageEvent) {
      if ((event.key === STORAGE_KEY || event.key === null) && event.newValue !== JSON.stringify(state)) {
        setStorageBlocked(true)
        setStorageError('다른 탭에서 저장 데이터가 변경되어 덮어쓰기 방지를 위해 자동 저장을 중지했습니다. 현재 내용을 백업한 뒤 새로고침해 주세요.')
      }
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [state])
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.dataset.theme =
      state.preferences.theme === 'system' ? (query.matches ? 'dark' : 'light') : state.preferences.theme
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [state.preferences.theme])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 4000)
    return () => window.clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    const query = window.matchMedia(mobileQuery)
    const closeDirectory = () => { setMobileOpen(false); setDesktopOpen(false) }
    query.addEventListener('change', closeDirectory)
    return () => query.removeEventListener('change', closeDirectory)
  }, [])
  useEffect(() => {
    if (!mobileOpen) return
    const main = document.querySelector<HTMLElement>('.main-shell')!
    const sidebar = document.querySelector<HTMLElement>('.sidebar')!
    const overflow = document.body.style.overflow
    main.inert = true
    document.body.style.overflow = 'hidden'
    sidebar.querySelector<HTMLElement>('.mobile-close')?.focus()
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMobileOpen(false)
      if (event.key !== 'Tab') return
      const elements = Array.from(sidebar.querySelectorAll<HTMLElement>('a, button')).filter(el => el.getClientRects().length)
      const first = elements[0]
      const last = elements.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => {
      main.inert = false
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', keydown)
      menuButton.current?.focus({ preventScroll: true })
    }
  }, [mobileOpen])

  function navigate(id: string) {
    setPageId(id); setOwnedSeed(null); setMarketSearch(undefined); setUpgrade(false)
    setMobileOpen(false); setDesktopOpen(false); window.scrollTo({ top: 0 })
  }
  function edit() {
    if (privacy) { setToast('정보 가리기를 해제한 뒤 수정할 수 있습니다.'); return }
    setEditing(true)
  }
  function saveProfile(profile: Profile, openingCash: number | null) {
    const wealth: WealthData = openingCash !== null && !user.wealth.accounts.length && user.profile.cash === null
      ? { ...user.wealth, recordedAssetBuckets: [...new Set([...(user.wealth.recordedAssetBuckets ?? []), 'cash' as const])],
        accounts: [{ id: newId(), name: '입출금 잔액', kind: 'cash', value: openingCash, principal: null,
          monthlyContribution: 0, annualReturnPercent: 0, annualDistributionPercent: 0, distributionTaxPercent: 0, annualFeePercent: 0,
          distributionMode: 'cash', liquid: true, availableFrom: null, housingEligible: true }] }
      : user.wealth
    try { parseBackup(JSON.stringify({ ...state, user: { ...user, profile, wealth } })) }
    catch (error) { setToast(error instanceof Error ? error.message : '내 정보를 확인해 주세요.'); return }
    if (demo) setDemoData(data => ({ ...data, profile }))
    else update(s => ({ ...s, user: { ...s.user, profile, wealth, onboardingDismissed: true } }))
    setEditing(false); setOnboarding(false)
    setToast(demo ? '데모 설정을 변경했습니다. 실제 정보에는 반영되지 않습니다.' : '내 정보를 반영했습니다.')
  }
  function skipOnboarding() {
    update(s => ({ ...s, user: { ...s.user, onboardingDismissed: true } }))
    setOnboarding(false)
  }
  function toggleDemo() {
    setDemo(value => !value)
    setToast(demo ? '내 데이터로 돌아왔습니다.' : '예시 데이터입니다. 내 데이터와 별도로 동작합니다.')
  }
  function setTheme(theme: Theme) { update(s => ({ ...s, preferences: { ...s.preferences, theme } })) }
  function setFinance(value: FinanceData): boolean {
    try {
      const finance = parseFinance(ledgerFinance(usesExpenseItems(user.finance) ? { ...value, expenseMode: 'items' } : value))
      // A successful edit must remain exportable/restorable within the backup size limit.
      parseBackup(JSON.stringify({ ...state, user: { ...user, finance } }))
      if (demo) setDemoData(data => ({ ...data, finance }))
      else update(s => ({ ...s, user: { ...s.user, finance } }))
      return true
    } catch (error) {
      setToast(error instanceof Error ? error.message : '금융 설정을 확인해 주세요.')
      return false
    }
  }
  function applyPayroll(changes: PayrollImportChanges) {
    const { records, net, base, contract, growth } = changes
    const profile = { ...user.profile, ...(net === undefined ? {} : { monthlyTakeHome: net }), ...(contract === undefined ? {} : { annualSalary: contract }) }
    const salary = { ...user.finance.salary, ...(net === undefined ? {} : { mode: 'direct' as const, directIncludesExtras: true, includesWork: true }),
      ...(base === undefined ? {} : { baseSalary: base }),
      ...(contract !== undefined && user.finance.salary.mode === 'annual' ? { annualGross: contract } : {}) }
    try {
      const finance = parseFinance({ ...user.finance, salary, payroll: records })
      const wealth = growth === undefined ? user.wealth : parseWealth({ ...user.wealth, projection: {
        ...user.wealth.projection, salaryGrowthPercent: growth, economy: { ...user.wealth.projection.economy, salary: growth },
      } })
      parseBackup(JSON.stringify({ ...state, user: { ...user, profile, finance, wealth } }))
      if (demo) setDemoData(previous => ({ ...previous, profile, finance, wealth }))
      else update(previous => ({ ...previous, user: { ...previous.user, profile, finance, wealth } }))
      setToast('확인한 급여 정보를 반영했습니다.')
      return true
    } catch (error) {
      setToast(error instanceof Error ? error.message : '급여 기록을 확인하세요.')
      return false
    }
  }
  function setWealth(value: WealthData): boolean {
    try {
      const recordedAssetBuckets = [...new Set([
        ...(value.recordedAssetBuckets ?? []), ...user.wealth.accounts.map(account => assetBucket[account.kind]),
        ...value.accounts.map(account => assetBucket[account.kind]),
      ])]
      const wealth = parseWealth({ ...value, recordedAssetBuckets,
        useLoans: user.wealth.loans.length > 0 || usesRegisteredLoans(value),
      })
      parseBackup(JSON.stringify({ ...state, version: 4, user: { ...user, wealth } }))
      if (demo) setDemoData(data => ({ ...data, wealth }))
      else update(s => ({ ...s, user: { ...s.user, wealth } }))
      return true
    } catch (error) {
      setToast(error instanceof Error ? error.message : '자산·대출 설정을 확인해 주세요.')
      return false
    }
  }
  function setSimulation(value: SimulationData): boolean {
    try {
      const simulation = parseSimulation(value)
      parseBackup(JSON.stringify({ ...state, version: 4, user: { ...user, simulation } }))
      if (demo) setDemoData(data => ({ ...data, simulation }))
      else update(s => ({ ...s, user: { ...s.user, simulation } }))
      return true
    } catch (error) {
      setToast(error instanceof Error ? error.message : '시뮬레이션 설정을 확인하세요.')
      return false
    }
  }
  function applyHomePlan(plan: HousingStrategy) {
    const housing = user.simulation.housing
    try {
      const simulation = parseSimulation({ ...user.simulation, housing: {
        ...housing, strategies: [...housing.strategies, plan], activeStrategyId: plan.id,
      } })
      parseBackup(JSON.stringify({ ...state, user: { ...user, simulation } }))
      if (demo) setDemoData(previous => ({ ...previous, simulation }))
      else update(previous => ({ ...previous, user: { ...previous.user, simulation } }))
      return true
    } catch (error) {
      setToast(error instanceof Error ? error.message : '주택 계획을 확인해 주세요.')
      return false
    }
  }
  function downloadBackup() {
    const url = URL.createObjectURL(new Blob([serializeBackup(state)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url; link.download = `aftr-${currentMonth}.backup.json`; link.click()
    URL.revokeObjectURL(url)
    setToast('실제 데이터 백업을 내려받았습니다. 파일은 암호화되지 않았습니다.')
  }
  async function importFile(file?: File) {
    if (!file) return
    if (file.size > 2_000_000) { setToast('백업은 2MB 이하만 지원합니다.'); return }
    try { setPendingRestore(parseBackup(await file.text())); setConfirm('restore') }
    catch (error) { setToast(error instanceof Error ? error.message : '파일을 읽을 수 없습니다.') }
  }
  function performConfirm() {
    const next = confirm === 'restore' && pendingRestore ? pendingRestore : createEmptyState()
    // Write first: keep the prior in-memory state if storage is unavailable.
    try { saveState(next); knownStorage.current = JSON.stringify(next) }
    catch { setToast('저장 공간에 쓸 수 없어 변경하지 않았습니다. 브라우저 권한을 확인해 주세요.'); return }
    setState(next); setStorageBlocked(false); setStorageError(null); setDemo(false)
    setConfirm(null); setPendingRestore(null); setPageId('home')
    setOnboarding(!next.user.onboardingDismissed)
    setToast('데이터를 반영했습니다.')
    if (confirm === 'reset') {
      try { localStorage.removeItem(LEGACY_STORAGE_KEY); localStorage.removeItem(PREVIOUS_STORAGE_KEY); localStorage.removeItem(WEALTH_STORAGE_KEY) }
      catch { setToast('현재 데이터는 초기화했으나 이전 버전 사본 삭제에 실패했습니다. 브라우저 저장 권한을 확인하세요.') }
    }
  }
  function openRecord() {
    if (privacy) { setToast('정보 가리기를 해제한 뒤 기록할 수 있습니다.'); return }
    setRecordDraft({ month: currentMonth, assets: summary.totalAssets, debt: balanceProfile.debt })
    setRecordOpen(true)
  }
  function saveRecord() {
    if (recordDraft.assets === null || recordDraft.debt === null) return
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(recordDraft.month) || recordDraft.month > currentMonth) {
      setToast('현재 월 또는 과거 월을 선택해 주세요.'); return
    }
    if (user.records.some(r => r.month === recordDraft.month)) {
      setToast('이미 기록된 월입니다. 기존 기록은 덮어쓰지 않습니다.'); return
    }
    const record: AssetRecord = { month: recordDraft.month, assets: recordDraft.assets, debt: recordDraft.debt }
    if (demo) setDemoData(data => ({ ...data, records: [...data.records, record] }))
    else update(s => ({ ...s, user: { ...s.user, records: [...s.user.records, record] } }))
    setRecordOpen(false); setToast('월말 자산 기록을 추가했습니다.')
  }

  const metrics = [
    { label: '월 예상 순수입', value: budget.income, note: '급여·성과급·부업·임대료', icon: BriefcaseBusiness, page: 'salary' },
    { label: '월 예상 총지출', value: budget.expenses, note: '생활비·보유비·대출 이자와 비용', icon: ArrowDownLeft, page: 'cashflow' },
    { label: '월 예상 잉여금', value: budget.surplus, note: '대출 원금 상환 후 · 투자 이체 전', icon: TrendingUp, page: 'cashflow' },
  ]

  return <div className="app-shell">
    {mobileOpen && <div className="nav-scrim" aria-hidden="true" onClick={() => setMobileOpen(false)} />}
    <aside id="main-navigation" className={`sidebar ${mobileOpen ? 'open' : ''}`} role={mobileOpen ? 'dialog' : undefined} aria-modal={mobileOpen || undefined} aria-label="전체 메뉴">
      <a className="brand" href="#home" aria-label="AFTR. 홈" onClick={e => { e.preventDefault(); navigate('home') }}>
        <span className="wordmark">AFTR.</span><small>See what comes next.</small>
      </a>
      <button className="mobile-close icon-button" aria-label="메뉴 닫기" onClick={() => setMobileOpen(false)}><X size={20} /></button>
      <div className="workspace-label"><div>나의 재무 설계<small>오늘부터, 다음의 나까지.</small></div><ShieldCheck size={15} /></div>
      <nav className="sidebar-primary" aria-label="핵심 메뉴">
        {mobilePages.map(({ id, label, icon: Icon }) => <button type="button" className={`nav-item ${currentGroup.pages.some(page => page.id === id) ? 'active' : ''}`}
          key={id} onClick={() => navigate(id)} aria-current={pageId === id ? 'page' : undefined}><Icon size={18} /><span>{label}</span></button>)}
        <button type="button" className={`nav-item ${desktopOpen || currentGroup.title === 'SYSTEM' ? 'active' : ''}`} aria-label="더보기 메뉴 열기"
          aria-expanded={desktopOpen} aria-controls="full-menu" onClick={() => setDesktopOpen(!desktopOpen)}><Menu size={18} /><span>더보기</span></button>
      </nav>
      {(mobileOpen || desktopOpen) && <nav id="full-menu" className="nav-directory" aria-label="전체 메뉴">{groups.map(group => <section className="nav-group" key={group.title}>
        <h2>{group.title}</h2>
        {group.pages.map(page => <button key={page.id} className={`nav-item ${pageId === page.id ? 'active' : ''}`} onClick={() => navigate(page.id)} aria-current={pageId === page.id ? 'page' : undefined}>
          <page.icon size={17} strokeWidth={1.7} /><span>{page.title}</span>
          {!implementedPages.has(page.id) && <span className="nav-planned" title={`Phase ${page.phase} 예정`}>예정</span>}
        </button>)}
      </section>)}</nav>}
      <div className="sidebar-bottom"><ShieldCheck size={16} /><div>내 데이터는 내 브라우저에<small>외부 서버로 전송하지 않습니다</small></div></div>
    </aside>

    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumb"><a className="topbar-wordmark" href="#home" aria-label="AFTR. 홈으로" onClick={e => { e.preventDefault(); navigate('home') }}>AFTR.</a><ChevronRight size={14} /><strong>{currentPage.title}</strong></div>
        <div className="toolbar">
          <span className={`save-state ${storageError ? 'error' : ''}`}><span />{storageError ? '저장 확인 필요' : '로컬 자동 저장'}</span>
          <button className={`demo-toggle ${demo ? 'selected' : ''}`} onClick={toggleDemo} aria-pressed={demo}><FlaskConical size={14} /><span>{demo ? '데모 종료' : '데모 보기'}</span></button>
          <span className="toolbar-divider" />
          {pageId !== 'home' && <button className="icon-button" title="내 프로필 편집" aria-label="내 프로필 편집" onClick={edit}><UserRound size={19} /></button>}
          <button className="icon-button" title={privacy ? '정보 표시' : '정보 가리기'} aria-label={privacy ? '정보 표시' : '정보 가리기'} onClick={() => update(s => ({ ...s, preferences: { ...s.preferences, privacy: !privacy } }))}>{privacy ? <EyeOff size={19} /> : <Eye size={19} />}</button>
          <button className="icon-button theme-toggle" title="화면 테마 전환" aria-label="화면 테마 전환" onClick={() => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')}><Sun className="sun-icon" size={19} /><Moon className="moon-icon" size={19} /></button>
        </div>
      </header>
      <main id="main-content">
        {storageError && <div role="alert" className="alert error-alert">{storageError}<button className="text-button" onClick={() => navigate('settings')}>저장 설정 확인 <ArrowRight size={14} /></button></div>}
        {demo && <div className="demo-banner"><FlaskConical size={16} /><span><strong>데모 모드</strong> 모든 수치는 가상의 예시이며, 실제 정보와 분리되어 있습니다.</span><button onClick={toggleDemo}>내 데이터로 돌아가기 <ArrowRight size={14} /></button></div>}
        {pageId === 'home' ? <div className="page-heading home-heading">
          <div className="hero-statement"><div className="eyebrow hero-brand">AFTR.</div><h1 aria-label="See what comes next.">See what<br />comes next.</h1></div>
          <div className="hero-intro"><p className="hero-korean">오늘의 선택, 내일의 자산.</p><p className="hero-description">당신의 소득부터 미래의 자산까지.<br />아직 오지 않은 내일을 시뮬레이션하세요.</p>
            <div className="button-row"><button className="button primary" onClick={edit}>내 정보 설정 <ArrowRight size={16} /></button><button className="button secondary" onClick={() => navigate('housing')}>내 집 계획 시작</button></div>
            <span className="hero-footnote">미래를 정하는 대신, 가능성을 살펴보세요.</span></div>
        </div> : <div className="page-heading">
           <div><h1>{currentPage.title}</h1></div>
         </div>}
        {pageId !== 'home' && <div className="workspace-links" role="group" aria-label="관련 기능">
          {currentGroup.pages.map(page => <button type="button" key={page.id} className="text-button"
            aria-current={page.id === pageId ? 'page' : undefined} onClick={() => navigate(page.id)}>{page.title}</button>)}
        </div>}

        {pageId === 'home' && <>
          <section className="wealth-overview" aria-label="자산 요약">
            <div className="wealth-main"><div className="section-label"><span className="section-index">01</span> 현재 순자산 <span className="tag">{demo ? '예시' : '사용자 입력'}</span></div><div className="wealth-number">{fmt(summary.netWorth)}</div>
              {summary.monthChange === null ? <p className="muted">월별 기록을 쌓으면 전월 대비 변화를 확인할 수 있어요.</p> : <p className={summary.monthChange >= 0 ? 'positive' : 'negative'}><TrendingUp size={14} />{sortedRecords.at(-1)?.month} 기록 기준 전월 대비 {fmt(summary.monthChange)}</p>}
               <div className="wealth-sub"><button className="home-detail-link" onClick={() => navigate('assets')}>총자산 <strong>{fmt(summary.totalAssets)}</strong></button><button className="home-detail-link" onClick={() => navigate('loans')}>총부채 <strong>{fmt(balanceProfile.debt)}</strong></button></div>
               {(summary.assetMissing || summary.debtsIncomplete) && <p className="small-note">입력한 금액 기준입니다. 미입력 자산·부채는 합계에 포함하지 않았습니다.</p>}
             </div>
             <div className="metric-grid">{metrics.map(metric => <button type="button" className="metric home-detail-link" key={metric.label} onClick={() => navigate(metric.page)}><metric.icon size={19} strokeWidth={1.5} /><span className="section-label">{metric.label}</span><strong>{fmt(metric.value)}</strong><small>{metric.note}</small></button>)}</div>
          </section>
          <div className="dashboard-primary">
            <section className="panel history-panel">
              <div className="panel-heading"><div><div className="section-kicker">YOUR PROGRESS</div><h2>자산의 흐름</h2><p>기록된 순자산을 차곡차곡 연결합니다.</p></div><div className="segmented" aria-label="차트 기간">{[['6', '6개월'], ['12', '1년'], ['all', '전체']].map(([id, label]) => <button key={id} aria-pressed={range === id} className={range === id ? 'selected' : ''} onClick={() => setRange(id)}>{label}</button>)}</div></div>
              <div className="chart-legend"><span className="legend-dot" />{demo ? '예시 자산 기록' : '사용자 자산 기록'}<span className="chart-caption">예측값 아님</span></div>
              <div className="asset-chart">
                {privacy ? <EmptyState icon={EyeOff} title="자산 정보가 가려져 있습니다" text="상단 눈 아이콘으로 다시 표시할 수 있어요." /> :
                  visibleRecords.length ? <Suspense fallback={<BrandLoading label="자산의 흐름을 불러오고 있습니다." />}><AssetChart records={visibleRecords} /></Suspense> :
                    <EmptyState icon={TrendingUp} title="첫 자산의 흐름을 만들어보세요" text="월별 실제 기록을 추가하면 차트가 표시됩니다." action="자산 기록 추가" onAction={openRecord} />}
              </div>
              <div className="panel-footer"><span><span className="tiny-dot" />{demo ? '가상 예시 데이터' : '사용자 입력 데이터'} · {visibleRecords.length}개 기록</span><button className="text-button" onClick={() => navigate('records')}>실제 기록 보기 <ArrowRight size={14} /></button></div>
            </section>
            <section className="panel goal-panel">
              <div className="panel-heading"><h2>다음 목적지</h2><Target size={19} className="muted" /></div>
              <span className="goal-kicker">MY NEXT MILESTONE</span><h3>목표 순자산</h3><div className="goal-amount">{fmt(p.targetAssets)}</div>
              <div className="goal-progress-label"><span>현재 달성률</span><strong>{privacy ? '•••' : summary.progress === null ? '미입력' : `${summary.progress.toFixed(1)}%`}</strong></div>
              <div className="progress-track"><span style={{ width: `${privacy ? 0 : Math.min(100, Math.max(0, summary.progress ?? 0))}%` }} /></div>
              <div className="goal-gap"><span>목표까지 남은 금액</span><strong>{fmt(p.targetAssets !== null && summary.netWorth !== null ? Math.max(0, p.targetAssets - summary.netWorth) : null)}</strong></div>
              <p className="goal-note"><CircleHelp size={14} />{privacy ? '목표 정보가 가려져 있습니다.' : targetReached ? `현재 가정에서 ${targetReached.month} 도달 예상 · 보장 아님` : '미래 자산에서 조건을 설정하면 목표 도달 여부를 확인할 수 있습니다.'}</p>
              <button className="button secondary full-width" onClick={edit}>나의 목표 설정 <ArrowRight size={15} /></button>
            </section>
          </div>

          <div className="dashboard-secondary">
            <section className="panel cash-panel">
               <div className="panel-heading"><h2>올해의 현금흐름</h2><span className="tag">현재 입력 기준 예상</span></div>
               <div className="cash-row"><span>연간 순수입</span><strong>{fmt(summary.annualTakeHome)}</strong></div>
               <div className="cash-row"><span>연간 잉여금</span><strong>{fmt(summary.annualSurplus)}</strong></div>
               <details className="formula"><summary>자산과 현금흐름 계산 근거</summary>
                 <p>순자산 = 총자산 − 등록 대출 {fmt(summary.loanBalance)} − 임차인에게 반환할 보증금 {fmt(summary.tenantDeposits)}. 상세 등록한 분류는 기존 요약값을 대체합니다.</p>
                 <p>이번 달 총지출은 생활비·보유비 {fmt(budget.expenseBase)} + 대출 이자 {fmt(budget.interest)} + 비용 {fmt(budget.costs)}입니다. 잉여금을 계산할 때는 원금 {fmt(budget.principal)}도 차감합니다.</p>
                 <p>성과급은 지급월에 반영합니다. 가상 주거 거래와 투자 이체는 위 수치에 포함하지 않습니다.</p>
               </details>
            </section>
            <section className="panel composition-panel">
              <div className="panel-heading"><h2>내 자산의 구성</h2><Wallet size={18} className="muted" /></div>
               <div className="composition-bar" aria-hidden="true">{composition.map(asset => <span key={asset.label} style={{ background: asset.color, width: !privacy && summary.totalAssets ? `${(asset.value ?? 0) / summary.totalAssets * 100}%` : 0 }} />)}</div>
               <div className="composition-list">{composition.map(asset => <button className="home-detail-link" key={asset.label} onClick={() => navigate(asset.page)}><span><i style={{ background: asset.color }} />{asset.label}</span><strong>{fmt(asset.value)}</strong></button>)}</div>
              <p className="small-note">연금·보증금은 즉시 쓸 수 있는 현금과 다릅니다.</p>
            </section>
            <section className="panel insight-panel">
              <div className="panel-heading"><h2>숫자로 읽는 나의 현재</h2><span className="tag">계산 기반</span></div>
               {summary.savingRate !== null ? <><div className="insight-highlight">{privacy ? '•••' : `${summary.savingRate.toFixed(1)}%`}<span>예상 저축률</span></div><p>월 순수입에서 소비와 이자를 제외해 남는 비중입니다. 원금 상환은 자산을 늘리는 쪽으로 분류합니다.</p></> : <><div className="insight-highlight">첫 번째 인사이트</div><p>월 소득과 지출을 입력하면 현금흐름의 여유를 확인할 수 있습니다.</p></>}
               <details className="formula"><summary>저축률 계산 근거 보기</summary><p>(월 순수입 − 월 총지출) ÷ 월 순수입 × 100. 수입이 0원이거나 미입력이면 계산하지 않습니다.</p></details>
              <div className="emergency-line"><ShieldCheck size={16} /><span>현금 기준 생활비 <strong>{privacy ? '•••' : summary.emergencyMonths === null ? '미입력' : `${summary.emergencyMonths.toFixed(1)}개월`}</strong></span></div>
            </section>
          </div>
          <section className="next-banner"><div><span>THE NEXT VERSION OF YOU</span><h3>오늘의 선택이 만들어가는 미래의 나.</h3><p>일하는 시간부터 살고 싶은 집까지, 서로 다른 내일을 비교하세요.</p></div><button className="text-button" onClick={() => navigate('scenarios')}>내 선택 비교하기 <ArrowRight size={16} /></button></section>
            <p className="dashboard-disclaimer">잔액은 등록한 실제 정보이고, 월·연간 현금흐름은 현재 급여·지출·약정 상환 기준의 예상입니다. 가상 주거 거래의 결과는 ‘미래 자산’에서 확인할 수 있습니다.</p>
            {budget.actualPayroll !== null && <p className="small-note">서류로 확인한 이번 달의 실제 급여 수입 <strong>{fmt(budget.actualPayroll)}</strong> · 예상 수입과 별도</p>}
        </>}

        {(pageId === 'salary' || pageId === 'cashflow') && <Suspense fallback={<BrandLoading />}>
          {pageId === 'salary' ? <SalaryPage key={demo ? 'demo' : 'real'} finance={user.finance} profile={p} wealth={user.wealth} hidden={privacy} onChange={setFinance} onEditProfile={edit} onGrowthSettings={() => navigate('projection')} onImport={() => setImportingPayroll(true)} /> : <CashFlowPage key={demo ? 'demo' : 'real'} user={user} hidden={privacy} onChange={setFinance} onEditProfile={edit} />}
        </Suspense>}
        {['assets', 'loans', 'projection'].includes(pageId) && <Suspense fallback={<BrandLoading />}>
          {pageId === 'assets' ? <AssetsPage key={demo ? 'demo' : 'real'} wealth={user.wealth} profile={p} hidden={privacy} onChange={setWealth} onOwned={() => navigate('owned')} /> : pageId === 'loans' ? <LoansPage key={demo ? 'demo' : 'real'} wealth={user.wealth} hidden={privacy} onChange={setWealth} onHousing={() => navigate('housing')} /> : <ProjectionPage key={demo ? 'demo' : 'real'} user={user} hidden={privacy} onChange={setWealth} />}
        </Suspense>}
        {['scenarios', 'goals', 'timeline'].includes(pageId) && <Suspense fallback={<BrandLoading />}>
          {pageId === 'scenarios' ? <ScenariosPage key={demo ? 'demo' : 'real'} user={user} hidden={privacy} onChange={setSimulation} /> : pageId === 'goals' ? <GoalsPage key={demo ? 'demo' : 'real'} user={user} hidden={privacy} onChange={setSimulation} onHousing={() => navigate('housing')} /> : <TimelinePage key={demo ? 'demo' : 'real'} user={user} hidden={privacy} onChange={setSimulation} />}
        </Suspense>}
        {['market', 'apartments', 'housing'].includes(pageId) && <Suspense fallback={<BrandLoading />}><RealEstatePage key={`${demo}:${pageId}`} mode={pageId as 'market' | 'apartments' | 'housing'} user={user} hidden={privacy} onChange={setSimulation}
          marketSearch={marketSearch} upgrade={upgrade} onProfile={edit} onFinance={navigate} onApplyPlan={applyHomePlan}
          onMarket={apartment => { navigate('market'); setMarketSearch(apartment) }}
          onHousing={upgrade => { navigate('housing'); setUpgrade(upgrade) }}
          onOwn={seed => { navigate('owned'); setOwnedSeed(seed) }} /></Suspense>}
        {pageId === 'owned' && <Suspense fallback={<BrandLoading />}><OwnedPropertiesPage key={demo ? 'demo' : 'real'} wealth={user.wealth}
          hidden={privacy} initialSeed={ownedSeed} onChange={setWealth} onSearch={() => navigate('market')} onHousing={() => { navigate('housing'); setUpgrade(true) }}
          onAssets={() => navigate('assets')} /></Suspense>}
        {pageId === 'freedom' && <Suspense fallback={<BrandLoading />}><AnalysisPage key={demo ? 'demo' : 'real'} user={user} hidden={privacy} onChange={setSimulation} /></Suspense>}
        {pageId === 'records' && <section className="panel records-panel">
          <div className="panel-heading"><div><h2>월별 자산 기록</h2><p>{demo ? '가상의 예시 기록입니다.' : '사용자가 확인한 실제 총자산과 부채를 기록합니다.'} 기존 월의 기록은 덮어쓰지 않습니다.</p></div><button className="button primary" onClick={openRecord}><Plus size={16} />기록 추가</button></div>
          {!sortedRecords.length ? <EmptyState icon={Clock3} title="아직 기록이 없습니다" text="현재 월 또는 과거 월의 실제 잔액을 기록해 보세요." /> :
            <div className="table-scroll"><table><thead><tr><th>기준 월</th><th>총자산</th><th>총부채</th><th>순자산</th><th>출처</th></tr></thead><tbody>{[...sortedRecords].reverse().map(record => <tr key={record.month}><td>{record.month}</td><td>{fmt(record.assets)}</td><td>{fmt(record.debt)}</td><td><strong>{fmt(record.assets - record.debt)}</strong></td><td><span className="tag">{demo ? '예시' : '사용자 입력'}</span></td></tr>)}</tbody></table></div>}
          <p className="small-note">현재 정보 수정은 과거 기록을 변경하지 않습니다. 실제 거래는 ‘수입 및 지출’, 예측 스냅샷과 실제 기록의 비교는 ‘경제적 자유 → 예측과 실제’에서 확인합니다.</p>
        </section>}

        {pageId === 'settings' && <div className="settings-layout">
          <section className="panel settings-panel"><div className="panel-heading"><div><h2>나의 기본 정보</h2><p>월 실수령 {fmt(p.monthlyTakeHome)} · 월 생활비 {fmt(p.monthlyExpenses)} · 목표 순자산 {fmt(p.targetAssets)}</p></div></div><button className="button secondary" onClick={edit}><SlidersHorizontal size={16} />{demo ? '데모 정보 수정' : '내 정보 수정'}</button><p className="small-note">홈·급여·생활비 화면에서 같은 기본 정보를 사용합니다.</p></section>
          <section className="panel settings-panel"><h2>화면 설정</h2><div className="setting-row"><div><strong>테마</strong><p>시스템 테마 또는 고정 테마를 선택하세요.</p></div><select aria-label="테마" value={state.preferences.theme} onChange={e => setTheme(e.target.value as Theme)}><option value="system">시스템 설정</option><option value="light">라이트</option><option value="dark">다크</option></select></div><div className="setting-row"><div><strong>민감한 금액 가리기</strong><p>차트와 금액을 화면에서 숨깁니다.</p></div><button className="button secondary" aria-pressed={privacy} onClick={() => update(s => ({ ...s, preferences: { ...s.preferences, privacy: !privacy } }))}>{privacy ? '가리기 해제' : '금액 가리기'}</button></div></section>
          <section className="panel settings-panel"><h2>백업 및 복원</h2><p className="muted">기본 JSON 백업은 암호화되지 않습니다. 아래 암호화 백업도 선택할 수 있습니다. 실제 금융정보가 포함되며 데모 데이터는 포함하지 않습니다.</p><div className="button-row"><button className="button secondary" onClick={downloadBackup}><Download size={16} />실제 데이터 백업</button><button className="button secondary" onClick={() => fileRef.current?.click()}><Upload size={16} />백업 복원</button></div><input type="file" accept=".json,application/json" hidden ref={fileRef} aria-label="백업 파일" onChange={e => { void importFile(e.target.files?.[0]); e.target.value = '' }} /><p className="small-note">최종 변경: {new Date(state.updatedAt).toLocaleString('ko-KR')} · 형식 v4 · v1/v2/v3 복원 지원</p><Suspense fallback={<p>암호화 도구 불러오는 중…</p>}><EncryptedBackupPanel plaintext={serializeBackup(state)} onRestore={text => { const restored = parseBackup(text); setPendingRestore(restored); setConfirm('restore') }} /></Suspense></section>
          <section className="panel settings-panel brand-about"><span className="wordmark">AFTR.</span><h2>오늘의 선택이 만들어가는 미래의 나</h2><p className="muted">애프터(After). 소득, 지출, 대출, 부동산, 투자 및 미래 자산을 시뮬레이션하는 개인 재무 설계 플랫폼.</p><p className="small-note">See what comes next. · 오늘의 선택, 내일의 자산.</p></section>
          <section className="panel settings-panel"><h2>개인정보와 저장 방식</h2><ul className="privacy-list"><li>로그인 없이 이 브라우저의 로컬 저장소를 사용합니다.</li><li>실제 금융정보를 외부 서버로 전송하지 않습니다.</li><li>공유 기기에서는 다른 사용자가 데이터에 접근할 수 있습니다.</li><li>브라우저 데이터 삭제·시크릿 모드 종료 시 데이터가 사라질 수 있습니다.</li><li>공식 실거래 조회는 사용자가 요청할 때 공개 지역·계약 월만 로컬 프록시로 전송합니다. 서버 키는 브라우저에 저장하지 않습니다.</li></ul></section>
          <Suspense fallback={null}><PropertyConnectionPanel /></Suspense>
          <section className="panel settings-panel danger-zone"><div><h2>모든 로컬 데이터 초기화</h2><p className="muted">정보, 기록, 화면 설정을 모두 삭제합니다. 먼저 백업을 권장합니다.</p></div><button className="button danger" onClick={() => setConfirm('reset')}>초기화</button></section>
        </div>}

        {!implementedPages.has(pageId) && <section className="panel planned-panel">
          <div className="planned-symbol"><currentPage.icon size={30} strokeWidth={1.3} /></div><span className="tag">Phase {currentPage.phase} · 미구현</span><h2>{currentPage.title}, 다음 단계에서 만나요.</h2><p>{currentPage.description}</p>
          <div className="planned-note"><ShieldCheck size={19} /><span>아직 계산 엔진이 연결되지 않았습니다.<br />근거 없는 결과나 임의의 시세는 표시하지 않습니다.</span></div>
          <button className="button primary" onClick={() => navigate('home')}>홈 대시보드로 <ArrowRight size={16} /></button>
          <div className="roadmap"><h3>개발 로드맵</h3>{[
            ['기본 구조 및 로컬 저장', '기초 집계·기록·개인정보 보호'],
            ['급여 및 현금흐름', '급여 규칙·추가 근무·성과급'],
            ['자산 및 대출', '월 단위 미래 자산 계산 엔진'],
            ['핵심 시뮬레이션', '목표 역산·시나리오·인생 이벤트'],
            ['부동산', '공식 데이터 검토·구매 예산·전략'],
            ['고급 분석', '은퇴·스트레스 테스트·검증'],
          ].map(([title, detail], i) => <div className={`roadmap-row ${i < 3 ? 'done' : ''}`} key={title}><span>{i < 3 ? <Check size={13} /> : `0${i + 1}`}</span><div><strong>{title}</strong><small>{detail}</small></div><span className="roadmap-status">{i < 3 ? '기본 구현' : '예정'}</span></div>)}</div>
        </section>}
        <footer className="page-footer"><span className="footer-brand">AFTR. <span>See what comes next.</span></span><span>오늘의 선택, 내일의 자산. · 로컬 우선 설계</span></footer>
      </main>
      <nav className="mobile-nav" aria-label="모바일 빠른 메뉴">
        {mobilePages.map(({ id, label, icon: Icon }) => <button key={id} className={currentGroup.pages.some(page => page.id === id) ? 'active' : undefined}
          onClick={() => navigate(id)} aria-current={pageId === id ? 'page' : undefined}>
          <Icon size={21} strokeWidth={1.7} aria-hidden="true" /><span>{label}</span>
        </button>)}
        <button ref={menuButton} className={mobilePages.some(page => page.id === pageId) ? undefined : 'active'} aria-label="더보기 메뉴 열기"
          aria-haspopup="dialog" aria-controls="main-navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}>
          <Menu size={21} strokeWidth={1.7} aria-hidden="true" /><span>더보기</span>
        </button>
      </nav>
    </div>
    {(editing || onboarding) && <Modal title={onboarding ? '나의 첫 번째 재무 스페이스' : demo ? '데모 기본 정보' : '내 기본 정보'} onClose={() => onboarding ? skipOnboarding() : setEditing(false)} wide><ProfileForm user={user} onboarding={onboarding} onSave={saveProfile} onPayroll={applyPayroll} onSkip={() => onboarding ? skipOnboarding() : setEditing(false)} /></Modal>}
    {importingPayroll && !privacy && <Modal title="서류로 자동 등록 · Smart Import" onClose={() => setImportingPayroll(false)} wide>
      <Suspense fallback={<p className="form-body">서류 분석 준비 중…</p>}><SmartImportPanel user={user} onApply={applyPayroll} onClose={() => setImportingPayroll(false)} /></Suspense>
    </Modal>}
    {confirm && <Modal title={confirm === 'reset' ? '모든 데이터를 초기화할까요?' : '백업으로 복원할까요?'} onClose={() => { setConfirm(null); setPendingRestore(null) }}><div className="form-body"><p>{confirm === 'reset' ? '이 브라우저의 실제 금융정보, 월별 기록, 화면 설정이 삭제됩니다. 이 작업은 되돌릴 수 없습니다.' : '현재 실제 정보와 기록이 백업 내용으로 교체됩니다. 현재 데이터를 먼저 백업했는지 확인하세요.'}</p>{confirm === 'restore' && pendingRestore && <p className="muted">백업 기준: {new Date(pendingRestore.updatedAt).toLocaleString('ko-KR')} · 자산 기록 {pendingRestore.user.records.length}건</p>}</div><div className="modal-footer"><button className="button secondary" onClick={() => { setConfirm(null); setPendingRestore(null) }}>취소</button><button className={`button ${confirm === 'reset' ? 'danger' : 'primary'}`} onClick={performConfirm}>{confirm === 'reset' ? '전체 초기화' : '복원 실행'}</button></div></Modal>}
    {recordOpen && <Modal title={demo ? '데모 자산 기록 추가' : '월별 실제 자산 기록'} onClose={() => setRecordOpen(false)}><form onSubmit={e => { e.preventDefault(); saveRecord() }}><div className="form-body"><p className="muted">해당 월말에 직접 확인한 잔액을 입력하세요. 현재 기본 정보와는 별도로 저장됩니다.</p><label className="field"><span>기준 월</span><input aria-label="기준 월" type="month" required value={recordDraft.month} max={currentMonth} onChange={e => setRecordDraft(r => ({ ...r, month: e.target.value }))} /></label><NumberInput label="기록할 총자산" value={recordDraft.assets} onChange={assets => setRecordDraft(r => ({ ...r, assets }))} /><NumberInput label="기록할 총부채" value={recordDraft.debt} onChange={debt => setRecordDraft(r => ({ ...r, debt }))} /><p className="small-note">동일 월 기록은 덮어쓰지 않습니다. 예측 스냅샷이 아닌 사용자 확인 기록입니다.</p></div><div className="modal-footer"><button type="button" className="button secondary" onClick={() => setRecordOpen(false)}>취소</button><button type="submit" className="button primary" disabled={recordDraft.assets === null || recordDraft.debt === null}>기록 저장</button></div></form></Modal>}
    <div className="toast-region" role="status" aria-live="polite">{toast && <div className="toast"><Check size={16} />{toast}</div>}</div>
  </div>
}

function EmptyState({ icon: IconComponent, title, text, action, onAction }: { icon: Icon; title: string; text: string; action?: string; onAction?: () => void }) {
  return <div className="empty-state"><IconComponent size={26} strokeWidth={1.4} /><h3>{title}</h3><p>{text}</p>{action && <button className="text-button" onClick={onAction}>{action}<ArrowRight size={14} /></button>}</div>
}
