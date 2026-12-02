export type Occupancy = 'owner' | 'jeonse' | 'monthly' | 'vacant'

export interface PropertyLocation {
  region: string
  neighborhood: string
  lot: string
  name: string
}

export interface MarketEstimate {
  price: number
  latestTrade: string
  updatedAt: string
  samples: number
  method: 'exact' | 'similar'
  partial: boolean
}
export interface OwnedPropertySeed {
  location: PropertyLocation
  address: string
  area: number
  estimate: MarketEstimate | null
  presalePrice?: number
}

export interface PropertyUse {
  occupancy: Occupancy
  tenantDeposit: number
  monthlyRent: number
  leaseEndMonth: string | null
}

export interface OwnedProperty extends PropertyUse {
  address: string
  unitLabel: string
  market: PropertyLocation | null
  area: number
  sharePercent: number
  purchasePrice: number
  presalePrice?: number
  acquiredOn: string
  currentPrice: number
  priceUpdatedAt: string
  estimate: MarketEstimate | null
  acquisitionTax: number
  acquisitionBrokerage: number
  annualHoldingTax: number
  monthlyMaintenance: number
  saleTax: number
  saleCosts: number
  loanIds: string[]
}

export const occupancyLabels: Record<Occupancy, string> = {
  owner: '실거주', jeonse: '전세 임대', monthly: '월세 임대', vacant: '공실·기타',
}

export const shareOf = (whole: number, percent: number) => Math.round(whole * percent / 100)

type UnitKey = { name: string } & Pick<OwnedProperty, 'address' | 'unitLabel' | 'area' | 'market'>

export function sameOwnedUnit(a: UnitKey, b: UnitKey) {
  if (a.area !== b.area || normalizedName(a.unitLabel) !== normalizedName(b.unitLabel)) return false
  if (a.market && b.market) {
    return a.market.region === b.market.region && a.market.neighborhood === b.market.neighborhood && a.market.lot === b.market.lot
      && normalizedName(a.market.name) === normalizedName(b.market.name)
  }
  return normalizedName(a.name) === normalizedName(b.name) && normalizedName(a.address) === normalizedName(b.address)
}
import { normalizedName } from './propertyMarket'
