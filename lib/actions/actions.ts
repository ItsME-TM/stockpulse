// Share actions (pure): splits, consolidations, bonus and scrip issues, and rights issues.
// They change how many shares there are, so old prices must be adjusted before comparing them with today's,
// and a holding's share count and average cost change too (the money invested stays the same).

export type ShareActionKind = 'split' | 'consolidation' | 'bonus' | 'scrip' | 'rights';

export interface ShareAction {
  id?: number;
  stockId: number;
  kind: ShareActionKind;
  exDate: string; // first day the price trades without it
  newShares: number; // ratio: newShares for every perHeld held
  perHeld: number;
  issuePrice: number | null; // rights only
  note?: string | null;
  url?: string | null;
}

export const KIND_LABELS: Record<ShareActionKind, string> = {
  split: 'Share split',
  consolidation: 'Consolidation',
  bonus: 'Bonus issue',
  scrip: 'Scrip dividend',
  rights: 'Rights issue',
};

// Actions that change your share count by themselves (a rights issue only does if you pay for the new shares).
export const AUTOMATIC_KINDS: ShareActionKind[] = ['split', 'consolidation', 'bonus', 'scrip'];

// Shares you have after the action for each share you had before.
// split "5 for 1" (5, 1) -> 5; consolidation "1 for 10" (1, 10) -> 0.1; bonus / scrip "1 for 10" (1, 10) -> 1.1.
export function shareMultiplier(action: ShareAction): number {
  if (action.kind === 'split' || action.kind === 'consolidation') return action.newShares / action.perHeld;
  if (action.kind === 'bonus' || action.kind === 'scrip') return (action.perHeld + action.newShares) / action.perHeld;
  return 1;
}

// Theoretical ex-rights price: the price once the cheaper new shares are added.
export function theoreticalExRightsPrice(priceBefore: number, newShares: number, perHeld: number, issuePrice: number): number {
  return (perHeld * priceBefore + newShares * issuePrice) / (perHeld + newShares);
}

// What to multiply prices before the ex-date by, so they compare with prices after it.
export function priceFactor(action: ShareAction, closeBefore: number | null): number {
  if (action.kind === 'rights') {
    if (closeBefore === null || closeBefore <= 0 || action.issuePrice === null) return 1;
    const terp = theoreticalExRightsPrice(closeBefore, action.newShares, action.perHeld, action.issuePrice);
    return terp < closeBefore ? terp / closeBefore : 1; // a rights issue above the market price changes nothing
  }
  return 1 / shareMultiplier(action);
}

// One factor per day of a [date, close] series (sorted by date): what to multiply that day's prices by so they
// compare with today's. 1 after the last action. Actions are applied newest first, so their factors stack.
export function adjustmentFactors(series: [string, number][], actions: ShareAction[]): number[] {
  const factors = series.map(() => 1);
  const sorted = [...actions].sort((a, b) => b.exDate.localeCompare(a.exDate));
  for (const action of sorted) {
    const firstAfter = series.findIndex(([date]) => date >= action.exDate);
    // Not happened yet (no price on or after the ex-date): today's prices are still the old shares' prices.
    if (firstAfter === -1) continue;
    const lastBeforeIndex = firstAfter - 1;
    if (lastBeforeIndex < 0) continue;
    const factor = priceFactor(action, series[lastBeforeIndex][1] * factors[lastBeforeIndex]);
    if (factor === 1) continue;
    for (let index = 0; index <= lastBeforeIndex; index++) factors[index] *= factor;
  }
  return factors;
}

// Adjusts a [date, close] series for every action, so a split doesn't look like a crash.
export function adjustCloses(series: [string, number][], actions: ShareAction[]): [string, number][] {
  if (actions.length === 0) return series;
  const factors = adjustmentFactors(series, actions);
  return series.map(([date, close], index) => [date, close * factors[index]]);
}

export interface HoldingAfterAction {
  quantity: number;
  avgCost: number;
  sharesAdded: number; // negative for a consolidation
}

// Your holding after a split / consolidation / bonus / scrip: same money invested, more (or fewer) shares.
// Fractions of a share are not issued on the CSE (they are paid out or dropped), so the count is rounded down.
export function applyActionToHolding(quantity: number, avgCost: number, action: ShareAction): HoldingAfterAction {
  const newQuantity = Math.floor(quantity * shareMultiplier(action));
  const totalCost = quantity * avgCost;
  return { quantity: newQuantity, avgCost: newQuantity > 0 ? totalCost / newQuantity : avgCost, sharesAdded: newQuantity - quantity };
}

export interface RightsChoice {
  key: 'subscribe' | 'sell_rights' | 'let_lapse';
  label: string;
  cashRs: number; // money you pay (negative) or get (positive)
  sharesAfter: number;
  valueAfterRs: number; // shares at the theoretical price, plus/minus the cash
  vsTodayRs: number; // change in your wealth compared with today
  text: string;
}

export interface RightsResult {
  entitledShares: number;
  terp: number;
  rightValue: number; // what one right is worth in theory
  discountPct: number; // issue price below today's price
  subscribeCostRs: number;
  choices: RightsChoice[];
}

export interface RightsInput {
  sharesHeld: number;
  price: number;
  newShares: number;
  perHeld: number;
  issuePrice: number;
}

function rupees(value: number): string {
  return `Rs ${Math.round(value).toLocaleString('en-US')}`;
}

// What each choice does to your money, in theory (the market price after the issue can differ).
export function rightsCalculator(input: RightsInput): RightsResult {
  const entitledShares = Math.floor((input.sharesHeld * input.newShares) / input.perHeld);
  const terp = theoreticalExRightsPrice(input.price, input.newShares, input.perHeld, input.issuePrice);
  const rightValue = Math.max(0, terp - input.issuePrice);
  const today = input.sharesHeld * input.price;
  const subscribeCostRs = entitledShares * input.issuePrice;

  const subscribeValue = (input.sharesHeld + entitledShares) * terp - subscribeCostRs;
  const sellValue = input.sharesHeld * terp + entitledShares * rightValue;
  const lapseValue = input.sharesHeld * terp;

  const choices: RightsChoice[] = [
    {
      key: 'subscribe',
      label: 'Take up the new shares',
      cashRs: -subscribeCostRs,
      sharesAfter: input.sharesHeld + entitledShares,
      valueAfterRs: subscribeValue,
      vsTodayRs: subscribeValue - today,
      text: `Pay ${rupees(subscribeCostRs)} for ${entitledShares.toLocaleString('en-US')} new shares. Your stake stays the same size.`,
    },
    {
      key: 'sell_rights',
      label: 'Sell your rights',
      cashRs: entitledShares * rightValue,
      sharesAfter: input.sharesHeld,
      valueAfterRs: sellValue,
      vsTodayRs: sellValue - today,
      text: `Sell the rights on the CSE while they trade, for about ${rupees(entitledShares * rightValue)} (they often sell below this).`,
    },
    {
      key: 'let_lapse',
      label: 'Do nothing',
      cashRs: 0,
      sharesAfter: input.sharesHeld,
      valueAfterRs: lapseValue,
      vsTodayRs: lapseValue - today,
      text: `The rights expire unused and your shares fall to about ${rupees(terp)} each: about ${rupees(today - lapseValue)} lost.`,
    },
  ];

  return {
    entitledShares,
    terp,
    rightValue,
    discountPct: input.price > 0 ? ((input.price - input.issuePrice) / input.price) * 100 : 0,
    subscribeCostRs,
    choices,
  };
}

export interface PossibleSplit {
  date: string;
  changePct: number;
  kind: 'split' | 'consolidation';
  newShares: number;
  perHeld: number;
}

const SPLIT_RATIOS = [2, 3, 4, 5, 10, 20, 25, 50, 100];
const RATIO_TOLERANCE = 0.06; // a split day's own price move on top of the ratio
const KNOWN_ACTION_DAYS = 7; // a recorded action this close to the jump explains it

function daysApart(first: string, second: string): number {
  return Math.abs(Date.parse(first) - Date.parse(second)) / 86_400_000;
}

// Overnight price jumps that look like a split (1/2, 1/5, 1/10 ...) or consolidation, and no action is recorded for.
// Normal CSE trading can't move a price this much in a day, so these are worth confirming against the announcements.
export function possibleSplits(series: [string, number][], known: ShareAction[]): PossibleSplit[] {
  const found: PossibleSplit[] = [];
  for (let index = 1; index < series.length; index++) {
    const [date, close] = series[index];
    const previous = series[index - 1][1];
    if (previous <= 0 || close <= 0) continue;
    const change = close / previous;
    if (known.some((action) => daysApart(action.exDate, date) <= KNOWN_ACTION_DAYS)) continue;
    for (const ratio of SPLIT_RATIOS) {
      if (Math.abs(change * ratio - 1) <= RATIO_TOLERANCE) {
        found.push({ date, changePct: (change - 1) * 100, kind: 'split', newShares: ratio, perHeld: 1 });
        break;
      }
      if (Math.abs(change / ratio - 1) <= RATIO_TOLERANCE) {
        found.push({ date, changePct: (change - 1) * 100, kind: 'consolidation', newShares: 1, perHeld: ratio });
        break;
      }
    }
  }
  return found;
}

// "Share split, 5 for 1, from 2026-12-02"
export function actionSentence(action: ShareAction): string {
  const ratio = `${action.newShares} for ${action.perHeld}`;
  const price = action.kind === 'rights' && action.issuePrice !== null ? ` at Rs ${action.issuePrice}` : '';
  return `${KIND_LABELS[action.kind]}, ${ratio}${price}, from ${action.exDate}`;
}
