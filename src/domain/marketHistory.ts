export interface MarketObservation { month: string; investmentPriceReturn: number; propertyPriceReturn: number; variableRateDelta: number }
export interface MarketHistory { name: string; sourceUrl: string; asOf: string; observations: MarketObservation[] }
