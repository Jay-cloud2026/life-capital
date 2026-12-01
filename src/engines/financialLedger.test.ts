import { expect, it } from 'vitest'
import { account, loan, projectionUser } from '../test/fixtures'
import { financialOverview } from './financialLedger'
import { projectCurrent } from './projection'
import { applyCurrentFinances, captureBase } from './scenario'

it('uses detailed balances and repayment once, retaining unrelated legacy summaries', () => {
  const user = projectionUser()
  user.profile = { ...user.profile, cash: 9_000, investments: 6_000, realEstate: 7_000, debt: 8_000, monthlyTakeHome: 900, monthlyExpenses: 500 }
  user.wealth.useAccounts = false
  user.wealth.useLoans = false
  user.wealth.accounts = [account({ value: 2_000 })]
  user.wealth.loans = [loan({ balance: 1_200 })]
  const home = financialOverview(user, '2026-01')
  expect(home).toMatchObject({ totalAssets: 15_000, netWorth: 13_800, assetMissing: true, budget: { income: 900, principal: 100, surplus: 300 } })
  expect(projectCurrent(user).opening).toMatchObject({ assets: 15_000, debt: 1_200, netWorth: 13_800, cash: 2_000 })
  const base = captureBase(user)
  user.wealth.accounts[0].value = 3_000
  expect(applyCurrentFinances(base, user).wealth.accounts[0].value).toBe(3_000)
  expect(base.wealth.accounts[0].value).toBe(2_000)
  user.wealth.recordedAssetBuckets = ['cash']
  user.wealth.accounts = []
  expect(financialOverview(user, '2026-01').totalAssets).toBe(13_000)
})
