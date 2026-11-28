// PDF -> text lines per page. Financial statements are tables, so text items are regrouped into rows
// by their vertical position (plain text extraction would mix up the columns).
import { getDocumentProxy } from 'unpdf';

const ROW_TOLERANCE = 3; // PDF units; items this close vertically belong to the same table row
const MAX_PAGES = 60; // interim statements are 10-40 pages; skip anything that looks like an annual report

interface TextItem {
  x: number;
  y: number;
  text: string;
}

// Pure: text items of one page -> lines, top to bottom, left to right.
// Rows are grouped by distance from the row's first item, not by rounding y into fixed buckets
// (rounding would split 700 and 701 into different rows).
export function itemsToLines(items: TextItem[]): string[] {
  const topToBottom = items.filter((item) => item.text.trim()).sort((a, b) => b.y - a.y); // PDF y grows upwards
  const rows: TextItem[][] = [];
  for (const item of topToBottom) {
    const currentRow = rows.at(-1);
    if (currentRow && currentRow[0].y - item.y <= ROW_TOLERANCE) currentRow.push(item);
    else rows.push([item]);
  }
  return rows.map((rowItems) =>
    rowItems
      .sort((a, b) => a.x - b.x)
      .map((item) => item.text.trim())
      .join('  '),
  );
}

export async function pdfPages(data: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(data);
  if (pdf.numPages > MAX_PAGES) throw new Error(`PDF has ${pdf.numPages} pages; too long for an interim report`);

  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const items: TextItem[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      items.push({ x: item.transform[4], y: item.transform[5], text: item.str });
    }
    pages.push(itemsToLines(items).join('\n'));
  }
  return pages;
}

const INCOME_PATTERN = /earnings per share|loss per share|\beps\b/i;
const BALANCE_PATTERN = /net assets? (value )?per share|total equity|equity attributable/i;
const CASH_FLOW_PATTERN = /cash (generated from|flows? from|from) operat|operating activities/i;
const MAX_PAGE_CHARS = 7000;

// Pure: the first income statement, balance sheet and cash flow pages. Group (consolidated) statements
// come before the company-only ones in Sri Lankan reports, so the first match is usually the group page.
export function pickStatementPages(pages: string[]): string[] {
  const incomeIndex = pages.findIndex((page) => INCOME_PATTERN.test(page) && /revenue|turnover|income|profit/i.test(page));
  const balanceIndex = pages.findIndex((page) => BALANCE_PATTERN.test(page));
  // Only when the income statement or balance sheet was found: a page that just mentions operating cash is not enough to read.
  const hasStatements = incomeIndex >= 0 || balanceIndex >= 0;
  const cashFlowIndex = hasStatements ? pages.findIndex((page) => CASH_FLOW_PATTERN.test(page) && /net cash|cash and cash equivalents/i.test(page)) : -1;
  const indexes = Array.from(new Set([incomeIndex, balanceIndex, cashFlowIndex].filter((index) => index >= 0))).sort((a, b) => a - b);
  return indexes.map((index) => `--- page ${index + 1} ---\n${pages[index].slice(0, MAX_PAGE_CHARS)}`);
}
