// Big holders over time for one stock: each top holder's % of the company on every top-20 list we have. Pure.

export interface SnapshotRow {
  as_of: string;
  holder_key: string;
  holder_name: string;
  pct: number | null;
}

export interface HolderLine {
  key: string; // safe series key for the chart: h0, h1 ...
  name: string;
  latestPct: number | null;
  firstPct: number | null;
}

export interface HolderHistory {
  dates: string[];
  holders: HolderLine[];
  points: ({ date: string } & Record<string, number | string | null>)[];
}

export const HOLDERS_SHOWN = 5;

// The biggest holders on the newest list, followed back through the older lists (null where they were not in the top 20).
export function holderHistory(rows: SnapshotRow[], shown = HOLDERS_SHOWN): HolderHistory | null {
  const dates = Array.from(new Set(rows.map((row) => row.as_of))).sort();
  if (dates.length < 2) return null;
  const newest = dates[dates.length - 1];
  const top = rows
    .filter((row) => row.as_of === newest && row.pct !== null)
    .sort((a, b) => Number(b.pct) - Number(a.pct))
    .slice(0, shown);
  if (top.length === 0) return null;

  const pctOf = new Map(rows.map((row) => [`${row.as_of}|${row.holder_key}`, row.pct === null ? null : Number(row.pct)]));
  const holders: HolderLine[] = top.map((row, index) => {
    const series = dates.map((date) => pctOf.get(`${date}|${row.holder_key}`) ?? null);
    return { key: `h${index}`, name: row.holder_name, latestPct: Number(row.pct), firstPct: series.find((value) => value !== null) ?? null };
  });
  const points = dates.map((date) => {
    const point: { date: string } & Record<string, number | string | null> = { date };
    top.forEach((row, index) => {
      point[`h${index}`] = pctOf.get(`${date}|${row.holder_key}`) ?? null;
    });
    return point;
  });
  return { dates, holders, points };
}
