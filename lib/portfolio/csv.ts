// Parses a holdings CSV (e.g. exported from ATrad). Column names are matched loosely
// because broker exports differ: we look for a symbol, a quantity and an average cost column.

export interface ParsedHolding {
  symbol: string;
  quantity: number;
  avgCost: number;
}

export interface CsvParseResult {
  holdings: ParsedHolding[];
  errors: string[];
}

const SYMBOL_HEADERS = ['symbol', 'security', 'code', 'stock', 'ticker'];
const QUANTITY_HEADERS = ['quantity', 'qty', 'holding', 'shares', 'volume'];
const COST_HEADERS = ['avg', 'average', 'cost', 'price'];

export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let insideQuotes = false;
  for (const character of line) {
    if (character === '"') {
      insideQuotes = !insideQuotes;
    } else if (character === ',' && !insideQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function findColumn(headers: string[], keywords: string[]): number {
  return headers.findIndex((header) => keywords.some((keyword) => header.includes(keyword)));
}

function toNumber(text: string): number {
  return Number(text.replace(/[^0-9.\-]/g, ''));
}

export function parseHoldingsCsv(text: string): CsvParseResult {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  const errors: string[] = [];
  if (lines.length < 2) return { holdings: [], errors: ['The CSV needs a header row and at least one data row.'] };

  const headers = splitCsvLine(lines[0]).map((header) => header.toLowerCase());
  const symbolColumn = findColumn(headers, SYMBOL_HEADERS);
  const quantityColumn = findColumn(headers, QUANTITY_HEADERS);
  // "avg cost" must win over a plain "price" column, so look for avg/average first.
  let costColumn = findColumn(headers, ['avg', 'average']);
  if (costColumn === -1) costColumn = findColumn(headers, COST_HEADERS);

  if (symbolColumn === -1 || quantityColumn === -1 || costColumn === -1) {
    return { holdings: [], errors: ['Could not find symbol, quantity and average cost columns in the header row.'] };
  }

  const holdings: ParsedHolding[] = [];
  lines.slice(1).forEach((line, index) => {
    const cells = splitCsvLine(line);
    const symbol = (cells[symbolColumn] ?? '').trim().toUpperCase();
    const quantity = toNumber(cells[quantityColumn] ?? '');
    const avgCost = toNumber(cells[costColumn] ?? '');
    if (!symbol || !(quantity > 0) || !(avgCost > 0)) {
      errors.push(`Row ${index + 2}: invalid symbol, quantity or cost`);
      return;
    }
    holdings.push({ symbol, quantity, avgCost });
  });
  return { holdings, errors };
}
