// Your whole wealth: shares plus fixed deposits, T-bills, bonds, unit trusts, savings and cash. Pure.

export type AssetKind = 'fd' | 'tbill' | 'bond' | 'unit_trust' | 'savings' | 'cash' | 'other';

export const ASSET_KINDS: { kind: AssetKind; label: string; earnsInterest: boolean }[] = [
  { kind: 'fd', label: 'Fixed deposit', earnsInterest: true },
  { kind: 'tbill', label: 'T-bill', earnsInterest: true },
  { kind: 'bond', label: 'Treasury bond / debenture', earnsInterest: true },
  { kind: 'unit_trust', label: 'Unit trust', earnsInterest: false },
  { kind: 'savings', label: 'Savings account', earnsInterest: false },
  { kind: 'cash', label: 'Cash', earnsInterest: false },
  { kind: 'other', label: 'Other', earnsInterest: false },
];

export interface OtherAsset {
  id: number;
  kind: AssetKind;
  name: string;
  amount: number;
  ratePct: number | null;
  startDate: string | null;
  maturityDate: string | null;
  notes: string | null;
}

export interface ValuedAsset extends OtherAsset {
  valueNow: number;
  daysToMaturity: number | null;
}

export interface WealthGroup {
  label: string;
  value: number;
  sharePct: number;
}

export interface WealthSummary {
  sharesValue: number;
  otherValue: number;
  netWorth: number;
  equityPct: number;
  groups: WealthGroup[];
  assets: ValuedAsset[];
  maturingSoon: ValuedAsset[];
  targetEquityPct: number | null;
  moveToTargetRs: number | null; // > 0: put this much more into shares; < 0: take this much out
}

const DAYS_PER_YEAR = 365;
export const MATURING_SOON_DAYS = 30;

function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000);
}

export function kindLabel(kind: AssetKind): string {
  return ASSET_KINDS.find((item) => item.kind === kind)?.label ?? kind;
}

// FDs, T-bills and bonds: what you put in plus simple interest so far (up to maturity), before tax.
// Unit trusts, savings, cash: the amount you entered is the current value.
export function valueNow(asset: OtherAsset, today: string): number {
  const earnsInterest = ASSET_KINDS.find((item) => item.kind === asset.kind)?.earnsInterest ?? false;
  if (!earnsInterest || asset.ratePct === null || !asset.startDate) return asset.amount;
  const end = asset.maturityDate && asset.maturityDate < today ? asset.maturityDate : today;
  const days = Math.max(0, daysBetween(asset.startDate, end));
  return asset.amount * (1 + (asset.ratePct / 100) * (days / DAYS_PER_YEAR));
}

export function summariseWealth(sharesValue: number, assets: OtherAsset[], today: string, targetEquityPct: number | null): WealthSummary {
  const valued: ValuedAsset[] = assets.map((asset) => ({
    ...asset,
    valueNow: valueNow(asset, today),
    daysToMaturity: asset.maturityDate ? daysBetween(today, asset.maturityDate) : null,
  }));
  const otherValue = valued.reduce((sum, asset) => sum + asset.valueNow, 0);
  const netWorth = sharesValue + otherValue;
  const share = (value: number) => (netWorth > 0 ? (value / netWorth) * 100 : 0);

  const byKind = new Map<string, number>();
  for (const asset of valued) byKind.set(kindLabel(asset.kind), (byKind.get(kindLabel(asset.kind)) ?? 0) + asset.valueNow);
  const groups: WealthGroup[] = [{ label: 'Shares (CSE)', value: sharesValue, sharePct: share(sharesValue) }];
  for (const [label, value] of byKind) groups.push({ label, value, sharePct: share(value) });
  groups.sort((a, b) => b.value - a.value);

  const maturingSoon = valued
    .filter((asset) => asset.daysToMaturity !== null && asset.daysToMaturity >= 0 && asset.daysToMaturity <= MATURING_SOON_DAYS)
    .sort((a, b) => (a.daysToMaturity ?? 0) - (b.daysToMaturity ?? 0));

  return {
    sharesValue,
    otherValue,
    netWorth,
    equityPct: share(sharesValue),
    groups,
    assets: valued,
    maturingSoon,
    targetEquityPct,
    moveToTargetRs: targetEquityPct === null || netWorth === 0 ? null : (targetEquityPct / 100) * netWorth - sharesValue,
  };
}

function rupees(value: number): string {
  return `Rs ${Math.round(value).toLocaleString('en-LK')}`;
}

// "NSB FD matures in 5 days (2026-12-01): about Rs 1,084,000 with interest."
export function maturitySentence(asset: ValuedAsset): string {
  let when = `in ${asset.daysToMaturity} days`;
  if (asset.daysToMaturity === 0) when = 'today';
  if (asset.daysToMaturity === 1) when = 'tomorrow';
  return `${asset.name} (${kindLabel(asset.kind)}) matures ${when} (${asset.maturityDate}): about ${rupees(asset.valueNow)} before tax. Decide where it goes next.`;
}

export function allocationSentence(summary: WealthSummary): string | null {
  if (summary.targetEquityPct === null || summary.moveToTargetRs === null) return null;
  const now = `${Math.round(summary.equityPct)}% in shares (target ${summary.targetEquityPct}%)`;
  if (Math.abs(summary.moveToTargetRs) < summary.netWorth * 0.02) return `${now}: on target.`;
  if (summary.moveToTargetRs > 0) return `${now}: about ${rupees(summary.moveToTargetRs)} more could go into shares.`;
  return `${now}: about ${rupees(-summary.moveToTargetRs)} could move from shares to safer holdings.`;
}
