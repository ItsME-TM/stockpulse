// Tests for the full-screen connections map's zoom: it opens readable, Fit shows all of it, and zooming keeps the spot
// under your fingers in place.
import { describe, expect, it } from 'vitest';
import { READABLE_WIDTH, clampWidth, scrollAfterZoom, zoomLimits } from '@/lib/ui/map-zoom';

describe('zoomLimits', () => {
  it('on an upright phone, fits the whole map to the width and opens bigger, at a readable size', () => {
    const limits = zoomLimits(374, 640, 760, 400);
    expect(limits.fit).toBe(374);
    expect(limits.start).toBe(READABLE_WIDTH);
    expect(limits.max).toBeGreaterThan(limits.start);
  });

  it('on a turned phone, fits by height and never opens smaller than the fit', () => {
    const limits = zoomLimits(800, 300, 760, 400);
    expect(limits.fit).toBeCloseTo(570);
    expect(limits.start).toBeGreaterThanOrEqual(limits.fit);
  });

  it('copes with a view that has no size yet', () => {
    const limits = zoomLimits(0, 0, 760, 400);
    expect(limits.fit).toBeGreaterThan(0);
    expect(Number.isFinite(limits.start)).toBe(true);
  });
});

describe('clampWidth', () => {
  const limits = zoomLimits(374, 640, 760, 400);
  it('keeps the map between Fit and the largest zoom', () => {
    expect(clampWidth(10, limits)).toBe(limits.fit);
    expect(clampWidth(100000, limits)).toBe(limits.max);
    expect(clampWidth(900, limits)).toBe(900);
    expect(clampWidth(Number.NaN, limits)).toBe(limits.start);
  });
});

describe('scrollAfterZoom', () => {
  it('keeps the point under the fingers in the same place on screen', () => {
    const next = scrollAfterZoom({ left: 100, top: 50 }, { x: 200, y: 150 }, 680, 1360);
    // The map point under the fingers was at 300,200 at 680 wide; at double size it is at 600,400.
    expect(next).toEqual({ left: 400, top: 250 });
  });

  it('never scrolls past the top-left edge', () => {
    expect(scrollAfterZoom({ left: 0, top: 0 }, { x: 200, y: 150 }, 680, 374)).toEqual({ left: 0, top: 0 });
  });
});
