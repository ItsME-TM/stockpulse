// Dividend income plan: the next 12 months month by month, how steadily each company pays, your yield on what you
// paid, and whether prices fall by the dividend on the XD day. Pure.
import { CorporateEventRow } from './calendar';

export const DIVIDEND_TAX_PCT = 15; // withholding tax taken before the dividend reaches you (check the current rate)
const SAME_DIVIDEND_DAYS = 60; // the first notice and the "(DATES)" notice of one dividend arrive within weeks
const PAYMENT_AFTER_XD_DAYS = 14; // when only the XD date is known
const ANNOUNCED_COVERS_DAYS = 45; // an announced dividend replaces the projected one near the same date
const MONTHS_AHEAD = 12;
const MIN_XD_CASES = 5;

export interface Dividend {
  stockId: number;
  symbol: string;
  amountPerShare: number;
  announcedOn: string | null;
  xdDate: string | null;
  paymentDate: string | null;
}

export interface IncomeHolding {
  stockId: number;
  symbol: string;
  quantity: number;
  avgCost: number;
  price: number | null;
}

export interface MonthIncome {
  month: string; // YYYY-MM
  announcedRs: number; // declared by the company
  expectedRs: number; // last year's dividend in the same month, repeated
}

export interface StockIncome {
  stockId: number;
  symbol: string;
  lastYearPerShare: number;
  yieldOnCostPct: number | null;
  currentYieldPct: number | null;
  yearsPaid: number; // of the last three years
  yearsChecked: number;
  steadiness: 'every year' | 'most years' | 'irregular' | 'none';
}

export interface XdDrop {
  cases: number;
  averageDropShare: number | null; // 0.85 = on XD day the price fell by 85% of the dividend
}

export interface IncomePlan {
  months: MonthIncome[];
  nextYearRs: number; // before tax
  nextYearAfterTaxRs: number;
  stocks: StockIncome[];
  xdDrop: XdDrop;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

function addYears(date: string, years: number): string {
  return `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;
}

function daysBetween(fromDate: string, toDate: string): number {
  return Math.abs(Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000;
}

// The day the cash arrives: the payment date, else about two weeks after XD, else the announcement.
export function payDay(dividend: Dividend): string | null {
  if (dividend.paymentDate) return dividend.paymentDate;
  if (dividend.xdDate) return addDays(dividend.xdDate, PAYMENT_AFTER_XD_DAYS);
  return dividend.announcedOn;
}

// One dividend is often announced twice (first notice, then the "(DATES)" notice): merge them.
export function mergeDividends(events: CorporateEventRow[]): Dividend[] {
  const merged: Dividend[] = [];
  const cash = events
    .filter((event) => event.kind === 'dividend' && event.amountPerShare !== null && event.amountPerShare > 0)
    .sort((a, b) => (a.announcedOn ?? '').localeCompare(b.announcedOn ?? ''));
  for (const event of cash) {
    const date = event.announcedOn ?? event.xdDate ?? '';
    const same = merged.find(
      (dividend) =>
        dividend.stockId === event.stockId &&
        dividend.amountPerShare === event.amountPerShare &&
        daysBetween(dividend.announcedOn ?? dividend.xdDate ?? date, date) <= SAME_DIVIDEND_DAYS,
    );
    if (same) {
      same.xdDate = same.xdDate ?? event.xdDate;
      same.paymentDate = same.paymentDate ?? event.paymentDate;
      continue;
    }
    merged.push({
      stockId: event.stockId,
      symbol: event.symbol,
      amountPerShare: event.amountPerShare as number,
      announcedOn: event.announcedOn,
      xdDate: event.xdDate,
      paymentDate: event.paymentDate,
    });
  }
  return merged;
}

function monthsFrom(today: string): string[] {
  const months: string[] = [];
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7));
  for (let index = 0; index < MONTHS_AHEAD; index += 1) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

function steadinessFor(yearsPaid: number, yearsChecked: number): StockIncome['steadiness'] {
  if (yearsPaid === 0) return 'none';
  if (yearsPaid === yearsChecked) return 'every year';
  if (yearsPaid >= yearsChecked - 1 && yearsChecked >= 3) return 'most years';
  return 'irregular';
}

// closes: stock -> sorted [date, close], for the XD-day check.
export function xdDrop(dividends: Dividend[], closes: Map<number, [string, number][]>, today: string): XdDrop {
  const shares: number[] = [];
  for (const dividend of dividends) {
    if (!dividend.xdDate || dividend.xdDate > today) continue;
    const series = closes.get(dividend.stockId) ?? [];
    const xdIndex = series.findIndex(([date]) => date >= dividend.xdDate!);
    if (xdIndex <= 0 || series[xdIndex][0] !== dividend.xdDate) continue; // no trade on the XD day
    const drop = series[xdIndex - 1][1] - series[xdIndex][1];
    shares.push(drop / dividend.amountPerShare);
  }
  if (shares.length === 0) return { cases: 0, averageDropShare: null };
  return { cases: shares.length, averageDropShare: shares.reduce((sum, share) => sum + share, 0) / shares.length };
}

export function incomePlan(dividends: Dividend[], holdings: IncomeHolding[], closes: Map<number, [string, number][]>, today: string): IncomePlan {
  const months = monthsFrom(today);
  const income = new Map(months.map((month) => [month, { month, announcedRs: 0, expectedRs: 0 }]));
  const lastMonth = months[months.length - 1];
  const yearAgo = addYears(today, -1);
  const stocks: StockIncome[] = [];

  for (const holding of holdings) {
    const own = dividends.filter((dividend) => dividend.stockId === holding.stockId);
    const announced = own.filter((dividend) => (payDay(dividend) ?? '') >= today);
    for (const dividend of announced) {
      const month = (payDay(dividend) as string).slice(0, 7);
      const slot = income.get(month);
      if (slot) slot.announcedRs += dividend.amountPerShare * holding.quantity;
    }
    // Last year's dividends, a year on, unless an announced one already covers that date.
    const lastYear = own.filter((dividend) => {
      const paid = payDay(dividend);
      return paid !== null && paid < today && paid >= yearAgo;
    });
    for (const dividend of lastYear) {
      const projected = addYears(payDay(dividend) as string, 1);
      if (projected.slice(0, 7) > lastMonth) continue;
      const covered = announced.some((next) => daysBetween(payDay(next) as string, projected) <= ANNOUNCED_COVERS_DAYS);
      if (covered) continue;
      const slot = income.get(projected.slice(0, 7));
      if (slot) slot.expectedRs += dividend.amountPerShare * holding.quantity;
    }

    const lastYearPerShare = lastYear.reduce((sum, dividend) => sum + dividend.amountPerShare, 0);
    const yearsChecked = 3;
    const thisYear = Number(today.slice(0, 4));
    const paidYears = new Set(own.map((dividend) => Number((payDay(dividend) ?? '0').slice(0, 4))).filter((year) => year > thisYear - yearsChecked && year <= thisYear));
    stocks.push({
      stockId: holding.stockId,
      symbol: holding.symbol,
      lastYearPerShare,
      yieldOnCostPct: holding.avgCost > 0 ? (lastYearPerShare / holding.avgCost) * 100 : null,
      currentYieldPct: holding.price ? (lastYearPerShare / holding.price) * 100 : null,
      yearsPaid: paidYears.size,
      yearsChecked,
      steadiness: steadinessFor(paidYears.size, yearsChecked),
    });
  }

  const monthList = months.map((month) => income.get(month) as MonthIncome);
  const nextYearRs = monthList.reduce((sum, month) => sum + month.announcedRs + month.expectedRs, 0);
  return {
    months: monthList,
    nextYearRs,
    nextYearAfterTaxRs: nextYearRs * (1 - DIVIDEND_TAX_PCT / 100),
    stocks: stocks.sort((a, b) => (b.yieldOnCostPct ?? 0) - (a.yieldOnCostPct ?? 0)),
    xdDrop: xdDrop(dividends, closes, today),
  };
}

export function xdSentence(drop: XdDrop): string | null {
  if (drop.cases < MIN_XD_CASES || drop.averageDropShare === null) return null;
  const share = Math.round(drop.averageDropShare * 100);
  const verdict =
    share >= 70
      ? 'buying just before XD to collect the dividend rarely pays after fees and the 15% tax'
      : 'prices have fallen by less than the dividend, but fees and tax still eat most of a quick dividend trade';
  return `On XD day your stocks fell by about ${share}% of the dividend on average (${drop.cases} cases): ${verdict}.`;
}
