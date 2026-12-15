import { describe, expect, it } from 'vitest';
import { axisDate, axisNumber, dateTickIndexes, niceScale, rupeeTick, tickAnchor, tickCountFor, tickNumber } from '@/components/chartAxis';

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

  it('builds a value scale of round numbers that covers the data', () => {
    expect(niceScale(142.3, 168.9, 5)).toEqual({ low: 140, high: 170, step: 10, ticks: [140, 150, 160, 170] });
    expect(niceScale(-3.27, 5.81, 6).ticks).toEqual([-4, -2, 0, 2, 4, 6]);
    expect(niceScale(0, 37250, 3).ticks).toEqual([0, 20000, 40000]);
    expect(niceScale(55, 55, 3).ticks).toEqual([54, 55, 56]);
  });

  it('keeps a fixed range and puts round ticks inside it', () => {
    expect(niceScale(0, 100, 4, true).ticks).toEqual([0, 50, 100]);
    expect(niceScale(142.3, 168.9, 3, true)).toEqual({ low: 142.3, high: 168.9, step: 10, ticks: [150, 160] });
  });

  it('fits the number of labels to the chart height', () => {
    expect(tickCountFor(40)).toBe(2);
    expect(tickCountFor(96)).toBe(4);
    expect(tickCountFor(400)).toBe(6);
  });

  it('labels each tick with the decimals its step needs', () => {
    expect(tickNumber(0.8, 0.05)).toBe('0.80');
    expect(tickNumber(12400, 200)).toBe('12,400');
    expect(tickNumber(7.5, 2.5)).toBe('7.5');
    expect([0, 500_000, 1_500_000].map((value) => rupeeTick(value, 500_000, 1_500_000))).toEqual(['Rs 0', 'Rs 0.5 mn', 'Rs 1.5 mn']);
    expect(rupeeTick(-5e9, 5e9, 1e10)).toBe('-Rs 5 bn');
  });
});
