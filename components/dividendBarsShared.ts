// Plain values shared by the Portfolio dividend card (a server component) and its bars (a client component).
// Kept out of DividendBars.tsx because that file is 'use client': a server component that imports a function or a
// constant from it gets a client reference, not the value, and calling monthLabel() there throws while the page renders.

export const RECEIVED_COLOR = '#00a888'; // dataviz slot 3: kept apart from the blue of the months ahead

export const BAR_AREA_PX = 88; // height of the bars' plot area (on the card)

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// '2026-03' -> 'Mar 26'
export function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
}
