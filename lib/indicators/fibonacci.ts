// Fibonacci retracement levels for the stock chart: the lines where a pullback is often watched for, worked out from
// the highest and lowest close in the days shown. In a rise (the low came first) the levels are measured down from the
// high; in a fall (the high came first) they are measured up from the low. They are reference lines, not predictions.

export const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

export interface FibLevel {
  ratio: number; // 0 to 1: how far back from the end of the move
  label: string; // e.g. "38.2%"
  price: number;
}

export interface FibRetracement {
  direction: 'up' | 'down'; // up: the low came before the high
  high: number;
  low: number;
  highIndex: number;
  lowIndex: number;
  levels: FibLevel[];
}

function ratioLabel(ratio: number): string {
  return `${Number((ratio * 100).toFixed(1))}%`;
}

// closes: oldest first (null = no price that day). Null when there are fewer than two prices or no move at all.
export function fibRetracement(closes: (number | null)[]): FibRetracement | null {
  let highIndex = -1;
  let lowIndex = -1;
  let count = 0;
  closes.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) return;
    count += 1;
    if (highIndex < 0 || value > (closes[highIndex] as number)) highIndex = index;
    if (lowIndex < 0 || value < (closes[lowIndex] as number)) lowIndex = index;
  });
  if (count < 2) return null;
  const high = closes[highIndex] as number;
  const low = closes[lowIndex] as number;
  const move = high - low;
  if (!(move > 0)) return null;
  const direction = lowIndex < highIndex ? 'up' : 'down';
  const levels = FIB_RATIOS.map((ratio) => ({
    ratio,
    label: ratioLabel(ratio),
    price: Math.round((direction === 'up' ? high - move * ratio : low + move * ratio) * 10000) / 10000,
  }));
  return { direction, high, low, highIndex, lowIndex, levels };
}
