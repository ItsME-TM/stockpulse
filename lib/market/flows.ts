// Foreign investor buying/selling on the CSE, market-wide. Pure.
// Foreign investors trade a small share of the market but follow research and macro calls; a steady run of net selling
// often comes before or with a weaker market (and the reverse). CSE publishes this only for the whole market, not per stock.

export interface FlowDay {
  date: string;
  net: number; // Rs bought minus Rs sold by foreign investors
}

export interface FlowSummary {
  days: number;
  netRs: number;
  buyDays: number;
  sellDays: number;
  direction: 1 | -1 | 0; // 1 = steady net buying, -1 = steady net selling, 0 = mixed
}

export const FLOW_WINDOW_DAYS = 10;
const STEADY_SHARE = 0.7; // 7 of 10 days in the same direction
const MEANINGFUL_NET_RS = 1_000_000_000; // and at least Rs 1 bn net over the window

// days: newest last.
export function summariseFlows(days: FlowDay[], window = FLOW_WINDOW_DAYS): FlowSummary {
  const recent = days.slice(-window);
  const netRs = recent.reduce((sum, day) => sum + day.net, 0);
  const buyDays = recent.filter((day) => day.net > 0).length;
  const sellDays = recent.filter((day) => day.net < 0).length;
  const fullWindow = recent.length >= window;

  let direction: FlowSummary['direction'] = 0;
  if (fullWindow && buyDays >= window * STEADY_SHARE && netRs >= MEANINGFUL_NET_RS) direction = 1;
  if (fullWindow && sellDays >= window * STEADY_SHARE && netRs <= -MEANINGFUL_NET_RS) direction = -1;
  return { days: recent.length, netRs, buyDays, sellDays, direction };
}

export function flowSentence(summary: FlowSummary): string {
  const billions = (Math.abs(summary.netRs) / 1e9).toFixed(1);
  const side = summary.netRs >= 0 ? 'bought' : 'sold';
  const base = `Over the last ${summary.days} trading days foreign investors net ${side} Rs ${billions} bn (buying on ${summary.buyDays} days, selling on ${summary.sellDays}).`;
  if (summary.direction === 1) return `${base} Steady foreign buying usually supports the big, liquid stocks.`;
  if (summary.direction === -1) return `${base} Steady foreign selling often weighs on the big, liquid stocks.`;
  return `${base} No clear direction.`;
}
