// Reads the "twenty largest shareholders" list out of a quarterly report's text (pure, no LLM).
// Input is the page text from lib/pdf/text.ts pdfPages (one line per table row, cells separated by spaces).
import { periodEndFromTitle } from '@/lib/fundamentals/reports';

export interface HolderRow {
  rank: number;
  name: string; // as printed
  shares: number;
  pct: number | null; // % of the company; some reports leave it out
}

export interface TopHoldersList {
  holders: HolderRow[];
  asOf: string | null; // date printed with the list ("as at 30th September 2026"), YYYY-MM-DD
  publicHoldingPct: number | null; // free float the report prints ("public holding 23.45%")
}

const HEADING_PATTERN =
  /\b(twenty|20)\s+(largest|major|top)\s+(share\s*holders|holders)\b|\btop\s+(twenty|20)\s+share\s*holders\b|\blargest\s+(twenty|20)\s+share\s*holders\b/i;
// A line like this after the list means the list is over (the public holding note, the directors' table ...).
const END_OF_LIST_PATTERN = /public\s+(share\s*)?holding|directors?'?\s+share\s*holding|non[- ]voting|float|^\s*total\b|sub\s*total/i;
// Page furniture that must not be glued onto a holder's name.
const NOT_A_NAME_PATTERN = /page\s+\d|as\s+at|notes?\b|percentage|share\s*holders|no\.\s+of\s+shares/i;
const PUBLIC_HOLDING_PATTERN = /public\s+(?:share\s*)?holding[^\n%]*?(\d{1,2}(?:\.\d+)?)\s*%/i;

const MAX_HOLDERS = 20;
const MIN_HOLDERS = 5; // fewer rows than this means we did not find the real table
const MIN_SHARES = 100; // a top-20 holder never has fewer; stops "No 1" in "A/C No 1" being read as shares
const MAX_WRAPPED_LINE_CHARS = 60;
const PCT_TOTAL_LIMIT = 100.5; // rounding in the report can push the sum a little over 100

function isShareCount(token: string): boolean {
  if (!/^\d{1,3}(,\d{3})+$/.test(token) && !/^\d{3,}$/.test(token)) return false;
  return Number(token.replace(/,/g, '')) >= MIN_SHARES;
}

function isPercent(token: string | undefined): boolean {
  if (!token) return false;
  if (!/^(\d{1,3}(\.\d+)?|\.\d+)%?$/.test(token)) return false;
  return Number(token.replace('%', '')) <= 100;
}

function toNumber(token: string): number {
  return Number(token.replace(/[,%]/g, ''));
}

interface ParsedLine {
  rank: number | null;
  name: string;
  shares: number;
  pct: number | null;
}

// "3  Seylan Bank PLC/Mr. W.D.D. Perera  12,500,000  4.25" -> { rank 3, name, shares, pct }.
// When the report shows two dates side by side, the first shares + % pair (the newer date) is used.
export function parseHolderLine(line: string): ParsedLine | null {
  const tokens = line.trim().split(/\s+/);
  let start = 0;
  let rank: number | null = null;
  if (/^\d{1,2}[.)]?$/.test(tokens[0] ?? '') && tokens.length > 2) {
    rank = Number(tokens[0].replace(/[.)]/g, ''));
    start = 1;
  }

  for (let index = start + 1; index < tokens.length; index++) {
    if (!isShareCount(tokens[index])) continue;
    const pctToken = tokens[index + 1];
    const isLastToken = index === tokens.length - 1;
    const hasPct = isPercent(pctToken);
    // Without a % column, only accept a comma-formatted count at the end of the line (a bare year like 2026 is not shares).
    if (!hasPct && !(isLastToken && tokens[index].includes(','))) continue;

    const name = tokens.slice(start, index).join(' ');
    if (!/[a-z]/i.test(name)) return null;
    return { rank, name, shares: toNumber(tokens[index]), pct: hasPct ? toNumber(pctToken as string) : null };
  }
  return null;
}

function lineHasLetters(line: string): boolean {
  return /[a-z]{2,}/i.test(line);
}

// Reads the rows below the heading, onto the next page if the table continues there.
function readRowsFrom(pageLines: string[][]): HolderRow[] {
  const rows: HolderRow[] = [];
  let namePrefix = ''; // "1  Hatton National Bank PLC/" on its own line when the numbers sit on the next line

  for (const lines of pageLines) {
    let previousRowOnThisPage: HolderRow | null = null;
    for (const line of lines) {
      if (rows.length >= MAX_HOLDERS) return rows;
      const parsed = parseHolderLine(line);

      if (!parsed) {
        if (rows.length > 0 && END_OF_LIST_PATTERN.test(line)) return rows;
        // "30 September 2026" also starts with a number, so dates and page furniture are not name starts.
        const startsWithRank = /^\s*\d{1,2}[.)]?\s+\D/.test(line) && periodEndFromTitle(line) === null && !NOT_A_NAME_PATTERN.test(line);
        if (startsWithRank && lineHasLetters(line)) {
          namePrefix = line.trim();
          continue;
        }
        // A long name wrapped onto a second line: glue it to the row above.
        const isWrappedName = previousRowOnThisPage && lineHasLetters(line) && line.length <= MAX_WRAPPED_LINE_CHARS && !NOT_A_NAME_PATTERN.test(line);
        if (isWrappedName && previousRowOnThisPage) previousRowOnThisPage.name = `${previousRowOnThisPage.name} ${line.trim()}`;
        continue;
      }

      let { rank, name } = parsed;
      if (namePrefix) {
        const prefixRank = namePrefix.match(/^(\d{1,2})[.)]?\s+(.*)$/);
        if (prefixRank && rank === null) rank = Number(prefixRank[1]);
        name = `${prefixRank ? prefixRank[2] : namePrefix} ${name}`.trim();
        namePrefix = '';
      }
      const nextRank = rank ?? rows.length + 1;
      // The rank going back down means a second list has started (e.g. non-voting shares): stop at the first.
      if (rows.length > 0 && nextRank <= rows[rows.length - 1].rank) return rows;

      const row: HolderRow = { rank: nextRank, name, shares: parsed.shares, pct: parsed.pct };
      rows.push(row);
      previousRowOnThisPage = row;
    }
  }
  return rows;
}

function looksLikeRealList(rows: HolderRow[]): boolean {
  if (rows.length < MIN_HOLDERS) return false;
  const pctTotal = rows.reduce((sum, row) => sum + (row.pct ?? 0), 0);
  return pctTotal <= PCT_TOTAL_LIMIT;
}

// Finds the heading, reads the table under it. Tries every page with the heading (a note may only mention the list).
export function parseTopHolders(pages: string[]): TopHoldersList | null {
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const lines = pages[pageIndex].split('\n');
    const headingLine = lines.findIndex((line) => HEADING_PATTERN.test(line));
    if (headingLine < 0) continue;

    const afterHeading = lines.slice(headingLine + 1);
    const nextPage = pages[pageIndex + 1]?.split('\n') ?? [];
    const holders = readRowsFrom([afterHeading, nextPage]);
    if (!looksLikeRealList(holders)) continue;

    const dateText = lines.slice(headingLine, headingLine + 4).join(' ');
    return { holders, asOf: periodEndFromTitle(dateText), publicHoldingPct: findPublicHolding(pages) };
  }
  return null;
}

export function findPublicHolding(pages: string[]): number | null {
  for (const page of pages) {
    const match = page.match(PUBLIC_HOLDING_PATTERN);
    if (match) return Number(match[1]);
  }
  return null;
}
