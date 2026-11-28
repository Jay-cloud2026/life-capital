import { describe, expect, it } from 'vitest'
import { estimateWithholding, estimateBonusWithholding, NTS_SAMPLE_TABLE, NTS_2024_TABLE, officialTableForDate, parseWithholdingTable } from './withholding'
import { estimateEmployeeInsurance, estimateEmploymentInsurance } from './tax'

describe('verified NTS example, bounded imported tables and 2026 insurance caps', () => {
  it('matches published four-family two-child example and 80/120 percent truncation', () => {
    expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 3500000, 4, 2, 100).incomeTax).toBe(3510)
    expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 3500000, 4, 2, 80).incomeTax).toBe(2800)
    expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 3500000, 4, 2, 120).incomeTax).toBe(4210)
    expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 3500000, 4, 2, 100).localTax).toBe(350)
  })
  it('never extrapolates absent salary/family bands or effective dates', () => {
    expect(() => estimateWithholding(NTS_SAMPLE_TABLE, '2027-01-01', 3500000, 4, 2, 100)).toThrow()
    const partial = { ...NTS_SAMPLE_TABLE, highIncome: undefined, familyBeyondEleven: false, rows: [{ lowerWon: 3500000, upperWon: 3520000, familyTaxes: [127220] }] }
    expect(() => estimateWithholding(partial, '2026-11-28', 3520000, 1, 0, 100)).toThrow()
    expect(() => estimateWithholding(partial, '2026-11-28', 3500000, 2, 0, 100)).toThrow()
    expect(() => estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 3500000, 1, 1, 100)).toThrow()
  })
  it('uses verified March 2026 child-credit transition and every official salary band', () => {
    expect(officialTableForDate('2026-02-28')).toBe(NTS_2024_TABLE)
    expect(officialTableForDate('2026-03-01')).toBe(NTS_SAMPLE_TABLE)
    expect(estimateWithholding(NTS_2024_TABLE, '2026-02-28', 3500000, 4, 2, 100).incomeTax).toBe(20180)
    expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-03-01', 3500000, 4, 2, 100).incomeTax).toBe(3510)
    for (const table of [NTS_2024_TABLE, NTS_SAMPLE_TABLE]) {
      expect(table.rows).toHaveLength(647)
      for (const row of table.rows) for (let family = 1; family <= 11; family++) {
        expect(estimateWithholding(table, table.effectiveFrom, row.lowerWon, family, 0, 100).incomeTax).toBe(row.familyTaxes[family - 1])
      }
    }
  })
  it('supports low pay, high-income statutory segments and family extrapolation without clamping too early', () => {
    expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 500000, 1, 0, 100).incomeTax).toBe(0)
    const samples = [[10000000,1507400],[14000000,2904400],[28000000,8118000],[30000000,8902000],[45000000,14902000],[87000000,32542000],[88000000,32992000]]
    for (const [pay, tax] of samples) expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', pay, 1, 0, 100).incomeTax).toBe(tax)
    expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 3500000, 12, 0, 100).baseTax).toBe(7270)
    expect(estimateWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 14000000, 100, 0, 100).incomeTax).toBe(0)
  })
  it('calculates bonus periods without duplicating previously withheld tax or automatically refunding', () => {
    const r = estimateBonusWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 30000000, 0, 3, 1000000, 1, 0, 100)
    expect(r.averagePay).toBe(10000000); expect(r.incomeTax).toBe(3522200)
    expect(estimateBonusWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 0, 3500000, 1, 1000000, 4, 2, 100).incomeTax).toBe(0)
    expect(() => estimateBonusWithholding(NTS_SAMPLE_TABLE, '2026-11-28', 0, 3500000, 0, 0, 4, 2, 100)).toThrow()
  })
  it('rejects overlapping ranges and unofficial sources', () => {
    expect(parseWithholdingTable(NTS_SAMPLE_TABLE)).toEqual(NTS_SAMPLE_TABLE)
    expect(() => parseWithholdingTable({ ...NTS_SAMPLE_TABLE, sourceUrl: 'https://nts.go.kr.evil.test' })).toThrow()
    expect(() => parseWithholdingTable({ ...NTS_SAMPLE_TABLE, rows: [...NTS_SAMPLE_TABLE.rows, ...NTS_SAMPLE_TABLE.rows] })).toThrow()
  })
  it('applies verified health premium floors/caps and employee unemployment insurance rate', () => {
    expect(estimateEmployeeInsurance('2026-11', 0, 0).health).toBe(10080)
    expect(estimateEmployeeInsurance('2026-11', 0, 1e10).health).toBe(4591740)
    expect(estimateEmploymentInsurance('2026-11', 3000000)).toBe(27000)
    expect(() => estimateEmploymentInsurance('2027-01', 3000000)).toThrow()
  })
})
