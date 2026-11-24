// Sri Lankan macro factors and which CSE sectors they help (+1) or hurt (-1) when the factor goes UP
// (or the event happens). A factor going DOWN flips every effect. Strength: 1 = mild, 2 = clear, 3 = strong.
// This is the single source for the summarizer's factor list, the exposure score and the UI.

// Sector names exactly as the CSE company profile shows them (GICS industry groups).
export const SECTOR = {
  energy: 'Energy',
  materials: 'Materials',
  capitalGoods: 'Capital Goods',
  commercialServices: 'Commercial & Professional Services',
  transport: 'Transportation',
  autos: 'Automobiles & Components',
  apparel: 'Consumer Durables & Apparel',
  consumerServices: 'Consumer Services', // hotels, leisure
  retail: 'Retailing',
  foodRetail: 'Food & Staples Retailing',
  foodBeverage: 'Food, Beverage & Tobacco', // includes the tea/rubber plantations
  household: 'Household & Personal Products',
  healthCare: 'Health Care Equipment & Services',
  banks: 'Banks',
  diversifiedFinancials: 'Diversified Financials', // finance and leasing companies
  insurance: 'Insurance',
  software: 'Software & Services',
  telecom: 'Telecommunication Services',
  utilities: 'Utilities',
  realEstate: 'Real Estate Management & Development',
} as const;

export interface SectorImpact {
  sector: string;
  effect: 1 | -1;
  strength: 1 | 2 | 3;
  why: string;
}

export interface MacroFactor {
  key: string;
  category: 'monetary' | 'policy' | 'political' | 'global' | 'shock' | 'sector';
  upLabel: string; // what direction = +1 means
  downLabel: string; // what direction = -1 means
  impacts: SectorImpact[];
}

function hit(sector: string, effect: 1 | -1, strength: 1 | 2 | 3, why: string): SectorImpact {
  return { sector, effect, strength, why };
}

export const MACRO_FACTORS: MacroFactor[] = [
  // Monetary and economy
  {
    key: 'policy_rate',
    category: 'monetary',
    upLabel: 'CBSL interest rate hike',
    downLabel: 'CBSL interest rate cut',
    impacts: [
      hit(SECTOR.diversifiedFinancials, -1, 3, 'leasing companies borrow at higher rates and lend less'),
      hit(SECTOR.autos, -1, 2, 'vehicle loans get more expensive'),
      hit(SECTOR.realEstate, -1, 2, 'housing loans get more expensive'),
      hit(SECTOR.capitalGoods, -1, 2, 'big groups carry a lot of debt'),
      hit(SECTOR.banks, -1, 1, 'bond prices fall and loan growth slows'),
      hit(SECTOR.retail, -1, 1, 'people spend less when loans cost more'),
    ],
  },
  {
    key: 'tbill_yield',
    category: 'monetary',
    upLabel: 'Treasury bill / bond yields rise',
    downLabel: 'Treasury bill / bond yields fall',
    impacts: [
      hit(SECTOR.diversifiedFinancials, -1, 2, 'funding costs rise'),
      hit(SECTOR.banks, -1, 1, 'existing bond holdings lose value'),
      hit(SECTOR.realEstate, -1, 1, 'safe deposits look better than property'),
      hit(SECTOR.insurance, 1, 1, 'new investments earn more'),
    ],
  },
  {
    key: 'inflation',
    category: 'monetary',
    upLabel: 'Inflation rises',
    downLabel: 'Inflation eases',
    impacts: [
      hit(SECTOR.foodBeverage, -1, 2, 'raw material costs rise and shoppers buy less'),
      hit(SECTOR.retail, -1, 2, 'customers have less spare money'),
      hit(SECTOR.household, -1, 2, 'customers switch to cheaper brands'),
      hit(SECTOR.foodRetail, -1, 1, 'shoppers buy smaller baskets'),
      hit(SECTOR.consumerServices, -1, 1, 'local leisure spending drops'),
    ],
  },
  {
    key: 'rupee_weak',
    category: 'monetary',
    upLabel: 'Rupee weakens against the US dollar',
    downLabel: 'Rupee strengthens against the US dollar',
    impacts: [
      hit(SECTOR.apparel, 1, 3, 'exporters earn dollars, so they get more rupees'),
      hit(SECTOR.foodBeverage, 1, 2, 'tea and rubber exporters earn more rupees'),
      hit(SECTOR.software, 1, 2, 'IT exporters earn dollars'),
      hit(SECTOR.consumerServices, 1, 1, 'hotels earn from tourists in dollars'),
      hit(SECTOR.autos, -1, 3, 'imported vehicles and parts get more expensive'),
      hit(SECTOR.retail, -1, 2, 'imported goods cost more'),
      hit(SECTOR.energy, -1, 2, 'fuel is imported in dollars'),
      hit(SECTOR.healthCare, -1, 2, 'medicines and equipment are imported'),
      hit(SECTOR.household, -1, 1, 'imported raw materials cost more'),
    ],
  },
  {
    key: 'reserves',
    category: 'monetary',
    upLabel: 'Foreign reserves rise',
    downLabel: 'Foreign reserves fall',
    impacts: [
      hit(SECTOR.banks, 1, 2, 'less risk of a currency crisis'),
      hit(SECTOR.autos, 1, 1, 'less chance of import restrictions'),
      hit(SECTOR.retail, 1, 1, 'imports stay available'),
      hit(SECTOR.capitalGoods, 1, 1, 'investor confidence improves'),
    ],
  },
  {
    key: 'remittances',
    category: 'monetary',
    upLabel: 'Worker remittances rise',
    downLabel: 'Worker remittances fall',
    impacts: [
      hit(SECTOR.banks, 1, 2, 'more deposits and a steadier rupee'),
      hit(SECTOR.retail, 1, 2, 'families have more to spend'),
      hit(SECTOR.foodRetail, 1, 1, 'more household spending'),
      hit(SECTOR.realEstate, 1, 1, 'migrant workers buy homes'),
      hit(SECTOR.diversifiedFinancials, 1, 1, 'more savings and loans'),
    ],
  },
  {
    key: 'gdp_growth',
    category: 'monetary',
    upLabel: 'Economic growth beats expectations',
    downLabel: 'Economic growth disappoints',
    impacts: [
      hit(SECTOR.banks, 1, 2, 'more loans and fewer bad debts'),
      hit(SECTOR.capitalGoods, 1, 2, 'groups sell more across all businesses'),
      hit(SECTOR.materials, 1, 1, 'more construction'),
      hit(SECTOR.retail, 1, 1, 'more consumer spending'),
      hit(SECTOR.consumerServices, 1, 1, 'more leisure spending'),
    ],
  },
  {
    key: 'foreign_flows',
    category: 'monetary',
    upLabel: 'Foreign investors buying CSE shares',
    downLabel: 'Foreign investors selling CSE shares',
    impacts: [
      hit(SECTOR.banks, 1, 2, 'foreigners mostly trade the big banks'),
      hit(SECTOR.capitalGoods, 1, 2, 'foreigners hold big groups like JKH'),
      hit(SECTOR.telecom, 1, 1, 'large liquid stocks benefit first'),
      hit(SECTOR.foodBeverage, 1, 1, 'large consumer stocks benefit'),
    ],
  },

  // Government, tax and policy
  {
    key: 'corporate_tax',
    category: 'policy',
    upLabel: 'Company income tax raised',
    downLabel: 'Company income tax cut',
    impacts: [
      hit(SECTOR.banks, -1, 3, 'banks pay extra taxes on top of income tax'),
      hit(SECTOR.diversifiedFinancials, -1, 2, 'profit after tax falls'),
      hit(SECTOR.insurance, -1, 2, 'profit after tax falls'),
      hit(SECTOR.capitalGoods, -1, 2, 'profit after tax falls'),
      hit(SECTOR.foodBeverage, -1, 2, 'profit after tax falls'),
      hit(SECTOR.telecom, -1, 2, 'profit after tax falls'),
      hit(SECTOR.materials, -1, 1, 'profit after tax falls'),
    ],
  },
  {
    key: 'vat_sscl',
    category: 'policy',
    upLabel: 'VAT / SSCL raised or widened',
    downLabel: 'VAT / SSCL reduced',
    impacts: [
      hit(SECTOR.retail, -1, 3, 'prices go up and shoppers buy less'),
      hit(SECTOR.foodRetail, -1, 2, 'supermarket prices go up'),
      hit(SECTOR.household, -1, 2, 'products cost more'),
      hit(SECTOR.telecom, -1, 2, 'phone and data bills go up'),
      hit(SECTOR.autos, -1, 2, 'vehicles cost more'),
      hit(SECTOR.foodBeverage, -1, 1, 'products cost more'),
    ],
  },
  {
    key: 'dividend_tax',
    category: 'policy',
    upLabel: 'Dividend or capital gains tax raised',
    downLabel: 'Dividend or capital gains tax cut',
    impacts: [
      hit(SECTOR.banks, -1, 1, 'investors keep less of each dividend'),
      hit(SECTOR.capitalGoods, -1, 1, 'investors keep less of each dividend'),
      hit(SECTOR.foodBeverage, -1, 1, 'high-dividend stocks become less attractive'),
      hit(SECTOR.telecom, -1, 1, 'high-dividend stocks become less attractive'),
      hit(SECTOR.diversifiedFinancials, -1, 1, 'investors keep less of each dividend'),
    ],
  },
  {
    key: 'export_tax_relief',
    category: 'policy',
    upLabel: 'Tax relief or concessions for exporters / BOI companies',
    downLabel: 'Tax relief for exporters removed',
    impacts: [
      hit(SECTOR.apparel, 1, 3, 'garment exporters pay less tax'),
      hit(SECTOR.software, 1, 1, 'IT exporters pay less tax'),
      hit(SECTOR.foodBeverage, 1, 1, 'tea and food exporters pay less tax'),
      hit(SECTOR.consumerServices, 1, 1, 'tourism earns foreign currency'),
    ],
  },
  {
    key: 'import_relaxation',
    category: 'policy',
    upLabel: 'Import restrictions eased (e.g. vehicle imports allowed)',
    downLabel: 'Import restrictions tightened',
    impacts: [
      hit(SECTOR.autos, 1, 3, 'vehicle dealers can sell again'),
      hit(SECTOR.diversifiedFinancials, 1, 2, 'more vehicles to lease'),
      hit(SECTOR.retail, 1, 2, 'more goods to sell'),
      hit(SECTOR.capitalGoods, 1, 1, 'machinery is easier to bring in'),
      hit(SECTOR.materials, -1, 1, 'local makers face more imported competition'),
      hit(SECTOR.household, -1, 1, 'local brands face more imported competition'),
    ],
  },
  {
    key: 'budget_stimulus',
    category: 'policy',
    upLabel: 'Budget increases spending / infrastructure',
    downLabel: 'Budget cuts spending',
    impacts: [
      hit(SECTOR.capitalGoods, 1, 3, 'construction and engineering contracts'),
      hit(SECTOR.materials, 1, 2, 'more cement and steel demand'),
      hit(SECTOR.banks, 1, 1, 'more project lending'),
      hit(SECTOR.realEstate, 1, 1, 'property demand improves'),
    ],
  },
  {
    key: 'electricity_tariff',
    category: 'policy',
    upLabel: 'Electricity tariff raised',
    downLabel: 'Electricity tariff cut',
    impacts: [
      hit(SECTOR.materials, -1, 3, 'cement and steel use a lot of power'),
      hit(SECTOR.apparel, -1, 2, 'factories pay more for power'),
      hit(SECTOR.consumerServices, -1, 2, 'hotels pay more for power'),
      hit(SECTOR.foodRetail, -1, 2, 'supermarkets run cooling all day'),
      hit(SECTOR.foodBeverage, -1, 1, 'factory costs rise'),
      hit(SECTOR.utilities, 1, 1, 'power producers may be paid more'),
    ],
  },
  {
    key: 'fuel_price',
    category: 'policy',
    upLabel: 'Local fuel prices raised (CPC / LIOC)',
    downLabel: 'Local fuel prices cut',
    impacts: [
      hit(SECTOR.transport, -1, 3, 'fuel is the biggest cost'),
      hit(SECTOR.materials, -1, 2, 'production and delivery cost more'),
      hit(SECTOR.foodBeverage, -1, 1, 'distribution costs rise'),
      hit(SECTOR.consumerServices, -1, 1, 'travel costs rise'),
      hit(SECTOR.retail, -1, 1, 'people have less spare money'),
      hit(SECTOR.energy, 1, 1, 'fuel retailers earn more per litre'),
    ],
  },
  {
    key: 'wage_hike',
    category: 'policy',
    upLabel: 'Minimum / estate wages raised',
    downLabel: 'Wage hike delayed or reduced',
    impacts: [
      hit(SECTOR.foodBeverage, -1, 3, 'plantations have huge labour costs'),
      hit(SECTOR.apparel, -1, 2, 'garment factories are labour heavy'),
      hit(SECTOR.consumerServices, -1, 1, 'hotel staff costs rise'),
      hit(SECTOR.retail, 1, 1, 'workers have more to spend'),
    ],
  },
  {
    key: 'price_controls',
    category: 'policy',
    upLabel: 'Government price controls added (gas, milk, medicine ...)',
    downLabel: 'Price controls removed',
    impacts: [
      hit(SECTOR.energy, -1, 2, 'LP gas prices are capped'),
      hit(SECTOR.foodBeverage, -1, 2, 'milk and food prices are capped'),
      hit(SECTOR.healthCare, -1, 2, 'medicine prices are capped'),
      hit(SECTOR.household, -1, 1, 'product prices are capped'),
    ],
  },
  {
    key: 'telecom_levy',
    category: 'sector',
    upLabel: 'Telecom levy or tax raised',
    downLabel: 'Telecom levy reduced',
    impacts: [hit(SECTOR.telecom, -1, 3, 'margins fall directly')],
  },

  // Political and international
  {
    key: 'election',
    category: 'political',
    upLabel: 'Election coming / political uncertainty',
    downLabel: 'Election over with a clear result',
    impacts: [
      hit(SECTOR.banks, -1, 2, 'investors wait before buying'),
      hit(SECTOR.capitalGoods, -1, 2, 'big projects are put on hold'),
      hit(SECTOR.diversifiedFinancials, -1, 1, 'investors wait before buying'),
      hit(SECTOR.consumerServices, -1, 1, 'tourists may wait'),
      hit(SECTOR.realEstate, -1, 1, 'buyers wait'),
    ],
  },
  {
    key: 'political_unrest',
    category: 'political',
    upLabel: 'Protests, strikes or political instability',
    downLabel: 'Political situation calms down',
    impacts: [
      hit(SECTOR.consumerServices, -1, 3, 'tourists cancel trips'),
      hit(SECTOR.banks, -1, 2, 'foreign investors sell'),
      hit(SECTOR.capitalGoods, -1, 2, 'business activity slows'),
      hit(SECTOR.retail, -1, 2, 'shops close and people spend less'),
      hit(SECTOR.diversifiedFinancials, -1, 2, 'loan repayments get harder'),
      hit(SECTOR.transport, -1, 1, 'movement is disrupted'),
    ],
  },
  {
    key: 'imf_progress',
    category: 'political',
    upLabel: 'IMF review passed / tranche approved',
    downLabel: 'IMF review delayed or failed',
    impacts: [
      hit(SECTOR.banks, 1, 3, 'confidence in the economy and bonds improves'),
      hit(SECTOR.diversifiedFinancials, 1, 2, 'lower risk and lower rates ahead'),
      hit(SECTOR.capitalGoods, 1, 2, 'foreign money comes back'),
      hit(SECTOR.insurance, 1, 1, 'bond holdings safer'),
      hit(SECTOR.realEstate, 1, 1, 'confidence improves'),
    ],
  },
  {
    key: 'debt_restructuring',
    category: 'political',
    upLabel: 'New losses on government debt (haircuts)',
    downLabel: 'Debt restructuring completed / resolved',
    impacts: [
      hit(SECTOR.banks, -1, 3, 'banks hold a lot of government bonds'),
      hit(SECTOR.insurance, -1, 2, 'insurers hold government bonds'),
      hit(SECTOR.diversifiedFinancials, -1, 2, 'bond holdings lose value'),
    ],
  },
  {
    key: 'credit_rating',
    category: 'political',
    upLabel: 'Sri Lanka credit rating upgraded',
    downLabel: 'Sri Lanka credit rating downgraded',
    impacts: [
      hit(SECTOR.banks, 1, 3, 'cheaper foreign funding and foreign buying'),
      hit(SECTOR.capitalGoods, 1, 1, 'foreign investors return'),
      hit(SECTOR.diversifiedFinancials, 1, 1, 'funding gets cheaper'),
      hit(SECTOR.insurance, 1, 1, 'bond holdings safer'),
    ],
  },
  {
    key: 'eu_gsp',
    category: 'political',
    upLabel: 'EU GSP+ secured or extended',
    downLabel: 'EU GSP+ at risk or lost',
    impacts: [
      hit(SECTOR.apparel, 1, 3, 'tax-free garment exports to Europe'),
      hit(SECTOR.foodBeverage, 1, 1, 'food and fish exports to Europe'),
    ],
  },
  {
    key: 'us_tariffs',
    category: 'political',
    upLabel: 'Higher US tariffs on Sri Lankan goods',
    downLabel: 'US tariffs on Sri Lankan goods reduced',
    impacts: [
      hit(SECTOR.apparel, -1, 3, 'the US is the biggest garment buyer'),
      hit(SECTOR.materials, -1, 1, 'rubber products exported to the US'),
    ],
  },
  {
    key: 'foreign_investment_deal',
    category: 'political',
    upLabel: 'New foreign investment / infrastructure deal (India, China, others)',
    downLabel: 'Foreign investment deal cancelled',
    impacts: [
      hit(SECTOR.capitalGoods, 1, 2, 'construction and engineering work'),
      hit(SECTOR.realEstate, 1, 2, 'land and property demand'),
      hit(SECTOR.transport, 1, 2, 'ports and logistics'),
      hit(SECTOR.materials, 1, 1, 'cement and steel demand'),
      hit(SECTOR.utilities, 1, 1, 'energy projects'),
      hit(SECTOR.consumerServices, 1, 1, 'business travel and hotels'),
    ],
  },

  // Global commodities and markets
  {
    key: 'oil_price',
    category: 'global',
    upLabel: 'World oil price rises',
    downLabel: 'World oil price falls',
    impacts: [
      hit(SECTOR.transport, -1, 3, 'fuel costs rise'),
      hit(SECTOR.utilities, -1, 2, 'thermal power gets more expensive'),
      hit(SECTOR.materials, -1, 2, 'energy-heavy production'),
      hit(SECTOR.energy, -1, 1, 'import bill rises before prices adjust'),
      hit(SECTOR.apparel, -1, 1, 'freight and power costs rise'),
    ],
  },
  {
    key: 'lpg_price',
    category: 'global',
    upLabel: 'World LP gas (propane) price rises',
    downLabel: 'World LP gas (propane) price falls',
    impacts: [
      hit(SECTOR.consumerServices, -1, 1, 'hotels and restaurants cook with LP gas'),
      hit(SECTOR.foodBeverage, -1, 1, 'bakeries and food factories use LP gas'),
    ],
  },
  {
    key: 'coal_price',
    category: 'global',
    upLabel: 'World coal price rises',
    downLabel: 'World coal price falls',
    impacts: [
      hit(SECTOR.materials, -1, 2, 'cement and steel making burn a lot of fuel'),
      hit(SECTOR.apparel, -1, 1, 'the coal power plant gets costlier, so electricity tariffs may rise'),
    ],
  },
  {
    key: 'cotton_price',
    category: 'global',
    upLabel: 'World cotton price rises',
    downLabel: 'World cotton price falls',
    impacts: [hit(SECTOR.apparel, -1, 1, 'cotton yarn and fabric (mostly imported) cost more')],
  },
  {
    key: 'tea_price',
    category: 'global',
    upLabel: 'Tea auction prices rise',
    downLabel: 'Tea auction prices fall',
    impacts: [hit(SECTOR.foodBeverage, 1, 3, 'tea plantations sell at higher prices')],
  },
  {
    key: 'rubber_coconut_price',
    category: 'global',
    upLabel: 'Rubber / coconut prices rise',
    downLabel: 'Rubber / coconut prices fall',
    impacts: [
      hit(SECTOR.foodBeverage, 1, 2, 'plantations sell at higher prices'),
      hit(SECTOR.household, -1, 1, 'coconut oil and similar inputs cost more'),
    ],
  },
  {
    key: 'food_commodities',
    category: 'global',
    upLabel: 'World wheat / sugar / milk powder / palm oil prices rise',
    downLabel: 'World food commodity prices fall',
    impacts: [
      hit(SECTOR.foodBeverage, -1, 3, 'raw materials for biscuits, flour, dairy cost more'),
      hit(SECTOR.foodRetail, -1, 2, 'shelf prices go up and volumes fall'),
      hit(SECTOR.household, -1, 1, 'palm oil and similar inputs cost more'),
    ],
  },
  {
    key: 'gold_price',
    category: 'global',
    upLabel: 'Gold price rises',
    downLabel: 'Gold price falls',
    impacts: [
      hit(SECTOR.diversifiedFinancials, 1, 2, 'pawning (gold loan) books are worth more'),
      hit(SECTOR.banks, 1, 1, 'pawning books are worth more'),
    ],
  },
  {
    key: 'global_slowdown',
    category: 'global',
    upLabel: 'Global slowdown / higher US interest rates',
    downLabel: 'Global recovery / lower US interest rates',
    impacts: [
      hit(SECTOR.apparel, -1, 2, 'fewer export orders'),
      hit(SECTOR.banks, -1, 1, 'foreign funds leave frontier markets'),
      hit(SECTOR.software, -1, 1, 'fewer overseas IT contracts'),
      hit(SECTOR.capitalGoods, -1, 1, 'foreign funds leave frontier markets'),
    ],
  },
  {
    key: 'shipping_disruption',
    category: 'global',
    upLabel: 'Shipping disruption (Red Sea, war, port problems)',
    downLabel: 'Shipping routes back to normal',
    impacts: [
      hit(SECTOR.apparel, -1, 2, 'freight costs and delays rise'),
      hit(SECTOR.retail, -1, 1, 'imported stock arrives late and costs more'),
      hit(SECTOR.autos, -1, 1, 'vehicle shipments delayed'),
      hit(SECTOR.transport, 1, 2, 'Colombo port gets more transshipment business'),
    ],
  },

  // Disasters, health and security shocks
  {
    key: 'pandemic',
    category: 'shock',
    upLabel: 'Pandemic / disease outbreak',
    downLabel: 'Outbreak under control',
    impacts: [
      hit(SECTOR.consumerServices, -1, 3, 'hotels and tourism stop'),
      hit(SECTOR.transport, -1, 2, 'travel collapses'),
      hit(SECTOR.retail, -1, 2, 'lockdowns close shops'),
      hit(SECTOR.healthCare, 1, 2, 'hospitals and medical demand rise'),
      hit(SECTOR.telecom, 1, 1, 'more data usage from home'),
    ],
  },
  {
    key: 'terror_attack',
    category: 'shock',
    upLabel: 'Terror attack / major security incident',
    downLabel: 'Security situation back to normal',
    impacts: [
      hit(SECTOR.consumerServices, -1, 3, 'tourists cancel trips'),
      hit(SECTOR.transport, -1, 1, 'travel drops'),
      hit(SECTOR.banks, -1, 1, 'investors panic and sell'),
      hit(SECTOR.retail, -1, 1, 'people stay home'),
    ],
  },
  {
    key: 'floods_cyclone',
    category: 'shock',
    upLabel: 'Floods / cyclone damage',
    downLabel: 'Recovery after floods',
    impacts: [
      hit(SECTOR.foodBeverage, -1, 2, 'crops and plantations damaged'),
      hit(SECTOR.insurance, -1, 2, 'insurers pay damage claims'),
      hit(SECTOR.materials, 1, 1, 'rebuilding needs cement and steel'),
      hit(SECTOR.capitalGoods, 1, 1, 'rebuilding contracts'),
    ],
  },
  {
    key: 'drought',
    category: 'shock',
    upLabel: 'Drought / low reservoir levels',
    downLabel: 'Good rains / reservoirs full',
    impacts: [
      hit(SECTOR.foodBeverage, -1, 2, 'crop output falls'),
      hit(SECTOR.utilities, -1, 1, 'hydro power falls, costlier thermal power used'),
      hit(SECTOR.materials, -1, 1, 'power costs and cuts'),
    ],
  },
  {
    key: 'middle_east_war',
    category: 'shock',
    upLabel: 'War or conflict in the Middle East',
    downLabel: 'Middle East conflict eases',
    impacts: [
      hit(SECTOR.banks, -1, 2, 'remittances from Gulf workers at risk'),
      hit(SECTOR.transport, -1, 2, 'oil and freight costs jump'),
      hit(SECTOR.materials, -1, 1, 'energy costs rise'),
      hit(SECTOR.consumerServices, -1, 1, 'tourists avoid the region'),
      hit(SECTOR.energy, -1, 1, 'fuel import costs jump'),
    ],
  },

  // Sector data releases
  {
    key: 'tourist_arrivals',
    category: 'sector',
    upLabel: 'Tourist arrivals rise',
    downLabel: 'Tourist arrivals fall',
    impacts: [
      hit(SECTOR.consumerServices, 1, 3, 'hotel occupancy and room rates rise'),
      hit(SECTOR.transport, 1, 1, 'more airline and travel business'),
      hit(SECTOR.retail, 1, 1, 'tourist spending'),
      hit(SECTOR.capitalGoods, 1, 1, 'big groups own hotels'),
    ],
  },
  {
    key: 'apparel_exports',
    category: 'sector',
    upLabel: 'Apparel export earnings rise',
    downLabel: 'Apparel export earnings fall',
    impacts: [
      hit(SECTOR.apparel, 1, 3, 'more orders for garment makers'),
      hit(SECTOR.banks, 1, 1, 'more trade finance'),
    ],
  },
  {
    key: 'construction_activity',
    category: 'sector',
    upLabel: 'Construction activity picks up',
    downLabel: 'Construction activity slows',
    impacts: [
      hit(SECTOR.materials, 1, 3, 'cement, steel and tiles sell more'),
      hit(SECTOR.capitalGoods, 1, 2, 'engineering and contracting work'),
      hit(SECTOR.realEstate, 1, 1, 'property projects move'),
    ],
  },
];

const FACTOR_BY_KEY = new Map(MACRO_FACTORS.map((factor) => [factor.key, factor]));

export function getFactor(key: string): MacroFactor | undefined {
  return FACTOR_BY_KEY.get(key);
}

export function eventLabel(factorKey: string, direction: number): string {
  const factor = getFactor(factorKey);
  if (!factor) return factorKey;
  return direction >= 0 ? factor.upLabel : factor.downLabel;
}

// CSE uses a few older sector names that mean the same as a GICS group.
const SECTOR_ALIASES: Record<string, string> = {
  powerandenergy: 'utilities',
};

// "Real Estate Management&Development" and "Real Estate Management & Development" are the same sector.
export function normalizeSector(sector: string): string {
  const letters = sector.toLowerCase().replace(/[^a-z]/g, '');
  return SECTOR_ALIASES[letters] ?? letters;
}

// Companies that do not react like the rest of their sector. Key = symbol without the ".N0000" part.
// `impacts` replace the sector impact for those factors; `ignore` lists factors that do not matter to the company.
export interface StockImpactOverride {
  name: string;
  impacts: Record<string, Omit<SectorImpact, 'sector'>>;
  ignore?: string[];
}

export const STOCK_IMPACTS: Record<string, StockImpactOverride> = {
  LGL: {
    name: 'Laugfs Gas',
    impacts: {
      lpg_price: { effect: -1, strength: 3, why: 'it imports LP gas, so its cost rises at once while the selling price waits for the government formula' },
      oil_price: { effect: -1, strength: 1, why: 'LP gas prices follow oil prices' },
      rupee_weak: { effect: -1, strength: 2, why: 'it pays for gas in US dollars' },
      price_controls: { effect: -1, strength: 3, why: 'a gas price cap squeezes its margin' },
    },
    ignore: ['fuel_price'],
  },
  LIOC: {
    name: 'Lanka IOC',
    impacts: {
      fuel_price: { effect: 1, strength: 2, why: 'it sells petrol and diesel, so it earns more per litre after a price hike' },
      oil_price: { effect: -1, strength: 2, why: 'it buys fuel in dollars and its margin shrinks until local prices follow' },
    },
    ignore: ['lpg_price', 'price_controls'],
  },
};

export function stockOverride(symbol: string | null | undefined): StockImpactOverride | undefined {
  if (!symbol) return undefined;
  return STOCK_IMPACTS[symbol.split('.')[0].toUpperCase()];
}

// The impact of one factor on one stock: company override first, then its sector. Undefined = not affected.
export function findImpact(factorKey: string, sector: string | null, symbol?: string | null): Omit<SectorImpact, 'sector'> | undefined {
  const override = stockOverride(symbol);
  if (override?.impacts[factorKey]) return override.impacts[factorKey];
  if (override?.ignore?.includes(factorKey)) return undefined;
  if (!sector || sector === 'Unknown') return undefined;
  const wanted = normalizeSector(sector);
  return getFactor(factorKey)?.impacts.find((impact) => normalizeSector(impact.sector) === wanted);
}

// Compact list for the summarizer prompt: "policy_rate: up = CBSL interest rate hike, down = CBSL interest rate cut".
export function factorListForPrompt(): string {
  return MACRO_FACTORS.map((factor) => `${factor.key}: up = ${factor.upLabel}; down = ${factor.downLabel}`).join('\n');
}
