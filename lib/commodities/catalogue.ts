// World prices shown on the World tab. Prices are stored in the display unit (US dollars, or rupees for usd_lkr).
// factorKey links a price to the macro factor catalogue (lib/macro/factors.ts), which says which sectors it moves.

export type CommodityGroup = 'Energy' | 'Metals' | 'Food & farming' | 'Currency';

export interface Commodity {
  code: string;
  yahooSymbol: string | null; // daily closes from Yahoo; null when the price comes from FRED instead
  // Monthly average price from FRED (free CSV, no key), for prices Yahoo no longer quotes. Monthly prices compare
  // this month with last month instead of 20 trading days.
  fredSeries?: string;
  name: string;
  unit: string; // shown after the price
  priceScale: number; // Yahoo price x scale = display price (some futures are quoted in US cents)
  group: CommodityGroup;
  factorKey: string | null; // null = shown for information only
  trendThresholdPct: number; // a 20-day move smaller than this counts as "steady"
  whyItMatters: string;
  // Optional local view of the price, e.g. "Rs 4,560 of gas in a 12.5 kg cylinder".
  localView?: (price: number, usdLkr: number) => string;
}

const LITRES_PER_BARREL = 158.987;
const PROPANE_KG_PER_GALLON = 1.93;
const CYLINDER_KG = 12.5;
const GRAMS_PER_TROY_OUNCE = 31.1035;
const GRAMS_PER_PAWN = 8; // one "pawn" (sovereign) of gold
const BUSHELS_PER_TONNE_WHEAT = 36.744;
const KG_PER_POUND = 0.453592;
const US_CENTS = 0.01;

function rupees(amount: number): string {
  return `Rs ${Math.round(amount).toLocaleString('en-US')}`;
}

export const COMMODITIES: Commodity[] = [
  {
    code: 'brent',
    yahooSymbol: 'BZ=F',
    name: 'Brent crude oil',
    unit: 'USD per barrel',
    priceScale: 1,
    group: 'Energy',
    factorKey: 'oil_price',
    trendThresholdPct: 7,
    whyItMatters: 'Sri Lanka imports all its oil. CPC and LIOC set local fuel prices each month from this, so local prices follow in 1-2 months.',
    localView: (price, usdLkr) => `Crude oil cost about ${rupees((price / LITRES_PER_BARREL) * usdLkr)} per litre before shipping, refining and taxes`,
  },
  {
    code: 'propane',
    yahooSymbol: 'B0=F',
    name: 'LP gas (propane)',
    unit: 'USD per gallon',
    priceScale: 1,
    group: 'Energy',
    factorKey: 'lpg_price',
    trendThresholdPct: 8,
    whyItMatters:
      'Cooking gas (Litro, Laugfs) is imported. The local cylinder price is revised each month by a formula based on world LP gas prices and the rupee.',
    localView: (price, usdLkr) =>
      `The gas in a ${CYLINDER_KG} kg cylinder costs about ${rupees((price / PROPANE_KG_PER_GALLON) * CYLINDER_KG * usdLkr)} on the world market (before shipping, bottling and taxes)`,
  },
  {
    code: 'natural_gas',
    yahooSymbol: 'NG=F',
    name: 'Natural gas (US)',
    unit: 'USD per MMBtu',
    priceScale: 1,
    group: 'Energy',
    factorKey: null,
    trendThresholdPct: 10,
    whyItMatters: 'Sri Lanka does not import natural gas (LNG) yet, so this is a sign of world energy costs rather than a direct cost.',
  },
  {
    code: 'coal',
    // Yahoo's coal future (MTF=F) stopped updating in February 2025 and now returns no prices. The IMF's monthly
    // world coal price (Australian thermal coal, which is what Norochcholai burns) is free on FRED.
    yahooSymbol: null,
    fredSeries: 'PCOALAUUSDM',
    name: 'Coal',
    unit: 'USD per tonne',
    priceScale: 1,
    group: 'Energy',
    factorKey: 'coal_price',
    trendThresholdPct: 10, // a 10% move in one month
    whyItMatters: 'The Norochcholai power plant runs on imported coal, and cement kilns burn fuel. Dearer coal pushes power costs and tariffs up.',
    localView: (price, usdLkr) => `About ${rupees(price * usdLkr)} per tonne`,
  },
  {
    code: 'gold',
    yahooSymbol: 'GC=F',
    name: 'Gold',
    unit: 'USD per ounce',
    priceScale: 1,
    group: 'Metals',
    factorKey: 'gold_price',
    trendThresholdPct: 5,
    whyItMatters: 'Banks and finance companies lend against gold (pawning). A higher gold price makes those loans safer and bigger.',
    localView: (price, usdLkr) => `24k gold about ${rupees((price / GRAMS_PER_TROY_OUNCE) * GRAMS_PER_PAWN * usdLkr)} per pawn (8 g), before local margins`,
  },
  {
    code: 'wheat',
    yahooSymbol: 'ZW=F',
    name: 'Wheat',
    unit: 'USD per bushel',
    priceScale: US_CENTS,
    group: 'Food & farming',
    factorKey: 'food_commodities',
    trendThresholdPct: 8,
    whyItMatters: 'All wheat is imported for flour, bread and biscuits.',
    localView: (price, usdLkr) => `About ${rupees(price * BUSHELS_PER_TONNE_WHEAT * usdLkr)} per tonne`,
  },
  {
    code: 'sugar',
    yahooSymbol: 'SB=F',
    name: 'Sugar',
    unit: 'USD per pound',
    priceScale: US_CENTS,
    group: 'Food & farming',
    factorKey: 'food_commodities',
    trendThresholdPct: 8,
    whyItMatters: 'Most sugar is imported. It is a big cost for biscuit, drink and sweet makers.',
    localView: (price, usdLkr) => `About ${rupees((price / KG_PER_POUND) * usdLkr)} per kg on the world market`,
  },
  {
    code: 'cotton',
    yahooSymbol: 'CT=F',
    name: 'Cotton',
    unit: 'USD per pound',
    priceScale: US_CENTS,
    group: 'Food & farming',
    factorKey: 'cotton_price',
    trendThresholdPct: 8,
    whyItMatters: 'Apparel makers import most of their cotton yarn and fabric.',
  },
  {
    code: 'usd_lkr',
    yahooSymbol: 'LKR=X',
    name: 'US dollar in rupees',
    unit: 'LKR per USD',
    priceScale: 1,
    group: 'Currency',
    factorKey: 'rupee_weak',
    trendThresholdPct: 2,
    whyItMatters: 'A rising number means the rupee is weakening: good for exporters, bad for importers. Every world price above is paid in dollars.',
  },
];

export const USD_LKR_CODE = 'usd_lkr';

export function getCommodity(code: string): Commodity | undefined {
  return COMMODITIES.find((commodity) => commodity.code === code);
}

// True for prices that only come once a month (FRED), so their trend compares months, not trading days.
export function isMonthly(commodity: Commodity): boolean {
  return Boolean(commodity.fredSeries);
}
