import { describe, expect, it } from 'vitest';
import { axisDate, axisNumber, dateTickIndexes, tickAnchor } from '@/components/chartAxis';

describe('chart axis helpers', () => {
  it('always labels the first and last date, and adds middle dates when there is room', () => {
    expect(dateTickIndexes(100, 600)).toEqual([0, 25, 50, 74, 99]);
    expect(dateTickIndexes(100, 250)).toEqual([0, 50, 99]);
    expect(dateTickIndexes(100, 120)).toEqual([0, 99]);
    expect(dateTickIndexes(2, 600)).toEqual([0, 1]);
    expect(dateTickIndexes(1, 600)).toEqual([0]);
    expect(dateTickIndexes(0, 600)).toEqual([]);
  });

  it('adds the year only when the chart spans two years', () => {
    expect(axisDate('2026-12-14', '2026-09-01', '2026-12-14')).toBe('14 Dec');
    expect(axisDate('2026-01-05', '2025-12-01', '2026-03-01')).toBe('5 Jan 2026');
  });

  it('keeps the end labels inside the chart', () => {
    expect([0, 1, 2].map((position) => tickAnchor(position, 3))).toEqual(['start', 'middle', 'end']);
  });

  it('uses enough decimals that close ticks stay apart', () => {
    expect(axisNumber(12345.6, 400)).toBe('12,346');
    expect(axisNumber(82.456, 3)).toBe('82.46');
    expect(axisNumber(0.7812, 0.05)).toBe('0.781');
  });
});
