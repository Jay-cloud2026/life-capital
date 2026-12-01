import type { EconomyRates, ProjectionSettings } from '../domain/wealth'
import { monthIndex } from './salary'

export function ratesForYear(settings: ProjectionSettings, year: number): EconomyRates {
  return { ...settings.economy, ...settings.economyYears?.find(entry => entry.year === year)?.rates }
}

/** Money at startMonth carried forward to the start of endMonth. */
export function growthBetween(startMonth: string, endMonth: string, rateForYear: (year: number) => number) {
  let start = monthIndex(startMonth)
  const end = monthIndex(endMonth)
  let factor = 1
  let segmentStart = start
  let rate = rateForYear(Math.floor(start / 12))
  while (start < end) {
    const year = Math.floor(start / 12)
    const nextRate = rateForYear(year)
    if (nextRate !== rate) {
      factor *= (1 + rate / 100) ** ((start - segmentStart) / 12)
      segmentStart = start
      rate = nextRate
    }
    start = Math.min(end, (year + 1) * 12)
  }
  return end <= segmentStart ? factor : factor * (1 + rate / 100) ** ((end - segmentStart) / 12)
}
