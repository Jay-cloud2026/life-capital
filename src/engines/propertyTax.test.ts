import { describe, expect, it } from 'vitest'
import { estimateStandardAcquisition, estimateStandardCapitalGains } from './propertyTax'
const calc = (price: number, share = 100) => estimateStandardAcquisition('2026-11-28', price, share, true)
describe('verified article 11 standard home acquisition tax', () => {
  it('applies standard bands and statutory fraction rounding', () => {
    expect(calc(600000000).acquisitionTax).toBe(6000000)
    expect(calc(600000001).ratePercent).toBe(1)
    expect(calc(600749999).ratePercent).toBe(1)
    expect(calc(600750000).ratePercent).toBe(1.01)
    expect(calc(700000000)).toEqual({ taxBase: 700000000, ratePercent: 1.67, acquisitionTax: 11690000 })
    expect(calc(750000000).acquisitionTax).toBe(15000000)
    expect(calc(900000000).acquisitionTax).toBe(27000000)
    expect(calc(1000000000).acquisitionTax).toBe(30000000)
  })
  it('uses whole home price for the rate, not the acquired share price', () => {
    expect(calc(1000000000, 50)).toEqual({ taxBase: 500000000, ratePercent: 3, acquisitionTax: 15000000 })
    expect(calc(700000000, 50).acquisitionTax).toBe(5845000)
  })
  it('rejects unknown policy scope, unverified dates and malformed money/share', () => {
    expect(() => estimateStandardAcquisition('2026-11-28', 1e9, 100, false)).toThrow()
    for (const date of ['2026-06-30', '2026-11-29', '2026-02-30']) expect(() => estimateStandardAcquisition(date, 1e9, 100, true)).toThrow()
    for (const share of [0, -1, 101, NaN, 0.001]) expect(() => calc(1e9, share)).toThrow()
    expect(() => calc(0)).toThrow()
  })
})

describe('ordinary taxable property capital gains before credits', () => {
  const calc = (years = 5, basic = 2500000, sale = 700000000) => estimateStandardCapitalGains('2026-11-28', sale, 500000000, 10000000, years, basic, true, true)
  it('deducts verified expenses, general long-term relief and only remaining annual allowance', () => {
    expect(calc()).toEqual({ gain: 190000000, deductionRate: 10, longTermDeduction: 19000000, taxable: 168500000, incomeTax: 44090000 })
    expect(calc(5, 0).taxable).toBe(171000000)
    expect(calc(2).deductionRate).toBe(0)
    expect(calc(50).deductionRate).toBe(30)
  })
  it('preserves a loss without inventing a negative tax refund', () => {
    expect(calc(5, 0, 400000000).gain).toBe(-110000000)
    expect(calc(5, 0, 400000000).incomeTax).toBe(0)
  })
  it('rejects short holding periods, unconfirmed cases and excess annual allowance', () => {
    expect(() => calc(1)).toThrow()
    expect(() => calc(5, 2500001)).toThrow()
    expect(() => estimateStandardCapitalGains('2027-01-01', 7e8, 5e8, 0, 5, 0, true, true)).toThrow()
    expect(() => estimateStandardCapitalGains('2026-11-28', 7e8, 5e8, 0, 5, 0, true, false)).toThrow()
  })
})
