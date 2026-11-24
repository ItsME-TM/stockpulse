// Plain-language sentences about a stock's key numbers, for the stock page. Pure.
import { formatNumber } from '@/lib/db/queries';
import { ScreenerRow } from './screener';

export interface SectorAverages {
  medianPe: number | null;
  medianPbv: number | null;
  count: number;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

const MIN_SECTOR_PEERS = 3;

// Medians, not averages: one company with a P/E of 400 would drag an average far off.
export function sectorAverages(rows: ScreenerRow[], sector: string | null): SectorAverages {
  if (!sector || sector === 'Unknown') return { medianPe: null, medianPbv: null, count: 0 };
  const peers = rows.filter((row) => row.sector === sector && !row.stale);
  const peValues = peers.map((row) => row.pe).filter((value): value is number => value !== null);
  const pbvValues = peers.map((row) => row.pbv).filter((value): value is number => value !== null);
  return {
    medianPe: peValues.length >= MIN_SECTOR_PEERS ? median(peValues) : null,
    medianPbv: pbvValues.length >= MIN_SECTOR_PEERS ? median(pbvValues) : null,
    count: peers.length,
  };
}

function compareToSector(value: number, sectorValue: number | null): string {
  if (sectorValue === null) return '';
  const cheaper = value < sectorValue * 0.8;
  const dearer = value > sectorValue * 1.2;
  let verdict = 'about the same as';
  if (cheaper) verdict = 'cheaper than';
  if (dearer) verdict = 'more expensive than';
  return ` The middle company in its sector is at ${formatNumber(sectorValue, 1)}, so it looks ${verdict} its peers.`;
}

export function explainKeyNumbers(row: ScreenerRow, sector: SectorAverages): string[] {
  const lines: string[] = [];

  if (row.epsTtm !== null && row.epsTtm <= 0) {
    lines.push(`It made a loss over the last 12 months (EPS Rs ${formatNumber(row.epsTtm)}), so P/E does not apply. Look at book value and the reason for the loss instead.`);
  } else if (row.pe !== null) {
    lines.push(`P/E ${formatNumber(row.pe, 1)}: you pay Rs ${formatNumber(row.pe, 1)} for every Rs 1 of yearly profit.${compareToSector(row.pe, sector.medianPe)}`);
  }

  if (row.navPerShare !== null && row.navPerShare <= 0) {
    lines.push(`Book value is negative (Rs ${formatNumber(row.navPerShare)} per share): the company owes more than it owns, so P/BV does not apply. This is a warning sign.`);
  } else if (row.pbv !== null) {
    const position = row.pbv < 1 ? 'less than' : 'more than';
    lines.push(`P/BV ${formatNumber(row.pbv, 2)}: the share costs ${position} the company's book value (Rs ${formatNumber(row.navPerShare)} per share).${compareToSector(row.pbv, sector.medianPbv)}`);
  }

  if (row.roePct !== null) {
    let quality = 'weak';
    if (row.roePct >= 15) quality = 'good';
    else if (row.roePct >= 8) quality = 'average';
    lines.push(`ROE ${formatNumber(row.roePct, 1)}%: it earns Rs ${formatNumber(row.roePct / 100, 2)} a year on each Rs 1 of shareholders' money, which is ${quality}.`);
  }

  if (row.profitGrowthPct !== null) {
    const direction = row.profitGrowthPct >= 0 ? 'up' : 'down';
    let period = 'Profit so far this financial year';
    let comparedWith = 'the same months last year';
    if (row.figuresSource === 'tradingview') {
      period = 'Profit over the last 12 months';
      comparedWith = 'the 12 months before';
    }
    lines.push(`${period} is ${direction} ${formatNumber(Math.abs(row.profitGrowthPct), 0)}% on ${comparedWith}.`);
  }

  if (row.dividendYieldPct !== null && row.dividendYieldPct > 0) {
    lines.push(
      `Dividend yield ${formatNumber(row.dividendYieldPct, 1)}%: at today's price, last year's dividends pay about Rs ${formatNumber(row.dividendYieldPct, 2)} a year for every Rs 100 invested.`,
    );
  }

  if (row.fromHighPct !== null) {
    lines.push(
      row.fromHighPct > -5
        ? 'The price is close to its highest level of the last 12 months.'
        : `The price is ${formatNumber(Math.abs(row.fromHighPct), 0)}% below its highest level of the last 12 months.`,
    );
  }

  if (row.betaAspi !== null) {
    let swing = 'moves about as much as the market';
    if (row.betaAspi >= 1.2) swing = 'swings more than the market (bigger gains and bigger falls)';
    else if (row.betaAspi <= 0.8) swing = 'is calmer than the market';
    lines.push(`Beta ${formatNumber(row.betaAspi, 2)}: the share ${swing}.`);
  }

  if (row.epsBasis === 'annualised') lines.push('The EPS is part-year profit scaled up to 12 months, so it is less exact for seasonal businesses.');
  if (row.stale) lines.push(`The latest report we have is for ${row.periodEnd}, so the profit figures may be out of date.`);
  return lines;
}
