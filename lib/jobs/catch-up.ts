// The evening catch-up pass: slow free AI models can leave the brief and stock signals undone in the main evening
// run, so the scheduler calls those jobs once more at the end. Pure helpers, kept out of the route files.

// The CSE closes at 14:30 SLT: a market-brief run that saved a brief after this is today's post-close brief.
// (market_brief keeps one row per day, so the morning brief and the evening one share it.)
export function postCloseStartIso(today: string): string {
  return new Date(`${today}T14:30:00+05:30`).toISOString();
}

// Stocks with no signal at all today go first, then those that only have a quant-only signal,
// so a short catch-up run never spends its time re-trying the same few stocks.
export function noSignalFirst<T extends { id: number }>(pending: T[], hasQuantOnly: Set<number>): T[] {
  return [...pending.filter((stock) => !hasQuantOnly.has(stock.id)), ...pending.filter((stock) => hasQuantOnly.has(stock.id))];
}
