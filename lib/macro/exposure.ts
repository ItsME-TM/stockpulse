// How much recent macro events help or hurt one sector. Pure function: events in, score + reasons out.
import { daysAgo } from '@/lib/dates';
import { eventLabel, findImpact, stockOverride } from './factors';

export interface MacroEventRow {
  event_date: string; // YYYY-MM-DD
  factor_key: string;
  direction: number; // +1 / -1
  title: string;
}

export interface ExposureItem {
  event: string; // "CBSL interest rate hike"
  effect: 1 | -1; // for this sector
  strength: number;
  why: string;
  eventDate: string;
  title: string;
}

export interface SectorExposure {
  score: number; // negative = headwind, positive = tailwind
  label: string;
  items: ExposureItem[];
}

export const EXPOSURE_WINDOW_DAYS = 14;
const EXPOSURE_HALF_LIFE_DAYS = 7;
const STRONG_EXPOSURE = 3;
const MILD_EXPOSURE = 1;

export function exposureLabel(score: number): string {
  if (score >= STRONG_EXPOSURE) return 'Strong tailwind';
  if (score >= MILD_EXPOSURE) return 'Tailwind';
  if (score <= -STRONG_EXPOSURE) return 'Strong headwind';
  if (score <= -MILD_EXPOSURE) return 'Headwind';
  return 'Neutral';
}

export function sectorExposure(sector: string | null, events: MacroEventRow[], now: Date = new Date()): SectorExposure {
  return stockExposure(null, sector, events, now);
}

// Same as sectorExposure, but uses the company's own impacts when it does not behave like its sector (lib/macro/factors STOCK_IMPACTS).
export function stockExposure(symbol: string | null, sector: string | null, events: MacroEventRow[], now: Date = new Date()): SectorExposure {
  const empty = { score: 0, label: exposureLabel(0), items: [] };
  const hasSector = Boolean(sector) && sector !== 'Unknown';
  if (!hasSector && !stockOverride(symbol)) return empty;

  let score = 0;
  const items: ExposureItem[] = [];
  for (const event of events) {
    const ageDays = Math.max(0, daysAgo(event.event_date + 'T00:00:00Z', now));
    if (ageDays > EXPOSURE_WINDOW_DAYS) continue;
    const impact = findImpact(event.factor_key, sector, symbol);
    if (!impact) continue;

    const effect = (impact.effect * (event.direction >= 0 ? 1 : -1)) as 1 | -1;
    score += effect * impact.strength * Math.pow(0.5, ageDays / EXPOSURE_HALF_LIFE_DAYS);
    items.push({
      event: eventLabel(event.factor_key, event.direction),
      effect,
      strength: impact.strength,
      why: impact.why,
      eventDate: event.event_date,
      title: event.title,
    });
  }

  items.sort((a, b) => b.strength - a.strength || b.eventDate.localeCompare(a.eventDate));
  const rounded = Math.round(score * 10) / 10;
  return { score: rounded, label: exposureLabel(rounded), items };
}
