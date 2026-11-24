// "What if" stress tests for a portfolio. Pure.
// A stock's move in a scenario = the market move x its beta + an extra move for each economy factor that hits its
// sector (from the macro factor engine, lib/macro/factors.ts). These are rough rules of thumb, not forecasts:
// they show which holdings are exposed and roughly how much, so you can decide before it happens.
import { eventLabel, findImpact } from '@/lib/macro/factors';
import { RiskPosition } from './portfolio';

export interface ScenarioShock {
  factorKey: string;
  direction: 1 | -1;
}

export interface Scenario {
  key: string;
  label: string;
  description: string;
  marketMovePct: number; // ASPI move
  shocks: ScenarioShock[];
}

export interface ScenarioReason {
  event: string;
  movePct: number;
  why: string;
}

export interface ScenarioLine {
  symbol: string;
  value: number;
  movePct: number;
  changeRs: number;
  marketPart: number; // % from the market move x beta
  reasons: ScenarioReason[]; // sector effects
  afterVsCostPct: number | null; // where the holding would stand against what you paid for it
}

export interface ScenarioResult {
  scenario: Scenario;
  lines: ScenarioLine[]; // worst first
  totalChangeRs: number;
  totalMovePct: number;
  afterVsCostPct: number | null; // whole portfolio after the shock vs what you paid
}

// Extra % move for a sector effect of strength 1 / 2 / 3 (mild / clear / strong).
export const MOVE_PCT_BY_STRENGTH: Record<number, number> = { 1: 2, 2: 5, 3: 10 };
const UNKNOWN_BETA = 1;
const WORST_CASE_FLOOR_PCT = -90; // a share price can't fall more than 100%; keep estimates believable

export const SCENARIOS: Scenario[] = [
  {
    key: 'crash',
    label: 'Market crash (ASPI -20%)',
    description: 'A broad sell-off like 2020 or 2022. Every stock falls by about the market move times its beta.',
    marketMovePct: -20,
    shocks: [],
  },
  {
    key: 'rupee',
    label: 'Rupee weakens 10%',
    description: 'The dollar becomes more expensive. Exporters gain; importers and companies with dollar costs lose.',
    marketMovePct: -3,
    shocks: [{ factorKey: 'rupee_weak', direction: 1 }],
  },
  {
    key: 'rate-hike',
    label: 'Interest rates up 2%',
    description: 'CBSL raises rates and T-bill yields follow. Borrowers and leasing companies suffer; deposits look better than shares.',
    marketMovePct: -6,
    shocks: [
      { factorKey: 'policy_rate', direction: 1 },
      { factorKey: 'tbill_yield', direction: 1 },
    ],
  },
  {
    key: 'rate-cut',
    label: 'Interest rates down 2%',
    description: 'CBSL cuts rates and T-bill yields fall. Money moves from deposits into shares; borrowers gain.',
    marketMovePct: 6,
    shocks: [
      { factorKey: 'policy_rate', direction: -1 },
      { factorKey: 'tbill_yield', direction: -1 },
    ],
  },
  {
    key: 'oil',
    label: 'Oil price jumps 30%',
    description: 'A world oil shock: fuel import bill, transport and power costs rise, and local fuel prices follow.',
    marketMovePct: -4,
    shocks: [
      { factorKey: 'oil_price', direction: 1 },
      { factorKey: 'fuel_price', direction: 1 },
    ],
  },
  {
    key: 'election',
    label: 'Election uncertainty',
    description: 'Investors wait on the sidelines before an uncertain election, with some protests or instability.',
    marketMovePct: -8,
    shocks: [
      { factorKey: 'election', direction: 1 },
      { factorKey: 'political_unrest', direction: 1 },
    ],
  },
  {
    key: 'global',
    label: 'Global slowdown',
    description: 'Weaker world demand and higher US rates: fewer export orders and tourists, foreign investors pull money out.',
    marketMovePct: -7,
    shocks: [
      { factorKey: 'global_slowdown', direction: 1 },
      { factorKey: 'foreign_flows', direction: -1 },
    ],
  },
  {
    key: 'imf',
    label: 'IMF review passed',
    description: 'A clean IMF review and tranche: confidence, reserves and foreign buying improve.',
    marketMovePct: 5,
    shocks: [
      { factorKey: 'imf_progress', direction: 1 },
      { factorKey: 'reserves', direction: 1 },
    ],
  },
  {
    key: 'tourism',
    label: 'Tourism boom',
    description: 'Tourist arrivals jump: hotels, travel and the big groups that own hotels earn more.',
    marketMovePct: 2,
    shocks: [{ factorKey: 'tourist_arrivals', direction: 1 }],
  },
];

export function getScenario(key: string | undefined): Scenario {
  return SCENARIOS.find((scenario) => scenario.key === key) ?? SCENARIOS[0];
}

function sectorReasons(position: RiskPosition, shocks: ScenarioShock[]): ScenarioReason[] {
  const reasons: ScenarioReason[] = [];
  for (const shock of shocks) {
    const impact = findImpact(shock.factorKey, position.sector, position.symbol);
    if (!impact) continue;
    reasons.push({
      event: eventLabel(shock.factorKey, shock.direction),
      movePct: impact.effect * shock.direction * MOVE_PCT_BY_STRENGTH[impact.strength],
      why: impact.why,
    });
  }
  return reasons;
}

export function runScenario(scenario: Scenario, positions: RiskPosition[]): ScenarioResult {
  const lines = positions.map((position) => {
    const marketPart = scenario.marketMovePct * (position.beta ?? UNKNOWN_BETA);
    const reasons = sectorReasons(position, scenario.shocks);
    const sectorPart = reasons.reduce((sum, reason) => sum + reason.movePct, 0);
    const movePct = Math.max(WORST_CASE_FLOOR_PCT, marketPart + sectorPart);
    const changeRs = (position.value * movePct) / 100;
    const cost = position.avgCost * position.quantity;
    const afterVsCostPct = cost > 0 ? ((position.value + changeRs - cost) / cost) * 100 : null;
    return { symbol: position.symbol, value: position.value, movePct, changeRs, marketPart, reasons, afterVsCostPct };
  });

  const totalValue = positions.reduce((sum, position) => sum + position.value, 0);
  const totalCost = positions.reduce((sum, position) => sum + position.avgCost * position.quantity, 0);
  const totalChangeRs = lines.reduce((sum, line) => sum + line.changeRs, 0);
  return {
    scenario,
    lines: lines.sort((a, b) => a.changeRs - b.changeRs),
    totalChangeRs,
    totalMovePct: totalValue > 0 ? (totalChangeRs / totalValue) * 100 : 0,
    afterVsCostPct: totalCost > 0 ? ((totalValue + totalChangeRs - totalCost) / totalCost) * 100 : null,
  };
}
