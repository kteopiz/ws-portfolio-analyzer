// Internal models. Wealthsimple column names stay inside the CSV parsers.

export interface Activity {
  effectiveDate: string;
  effectiveTime: string;
  settlementDate: string;
  accountId: string;
  accountName: string;
  accountType: string;
  activityType: string;
  activitySubType: string;
  description: string;
  direction: string;
  symbol: string;
  name: string;
  currency: string;
  quantity: number;
  unitPrice: number | null;
  commission: number | null;
  netCashAmount: number;
}

export interface Holding {
  accountName: string;
  accountType: string;
  accountClassification: string;
  accountId: string;
  symbol: string;
  exchange: string;
  mic: string;
  name: string;
  securityType: string;
  quantity: number;
  positionDirection: string;
  marketPrice: number;
  marketPriceCurrency: string;
  bookValueCad: number;
  bookValueCurrencyCad: string;
  bookValueMarket: number;
  bookValueCurrencyMarket: string;
  marketValue: number;
  marketValueCurrency: string;
  marketUnrealizedReturns: number;
  marketUnrealizedReturnsCurrency: string;
}

export interface HoldingsReport {
  holdings: Holding[];
  // Validated source timestamp, including its GMT offset.
  snapshotTimestamp: string;
}
