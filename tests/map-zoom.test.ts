// Tests for the full-screen connections map: it opens with the whole map showing, zoom keeps the spot under your
// fingers in place, the map can't be dragged off the screen, and finger movements are turned round with a turned view.
import { describe, expect, it } from 'vitest';
import { clampOffset, clampWidth, offsetAfterZoom, screenDeltaToView, screenPointToView, zoomLimits } from '@/lib/ui/map-zoom';

describe('zoomLimits', () => {
  it('fits a wide map to the width when the view is wide enough', () => {
    const limits = zoomLimits(800, 600, 760, 400);
    expect(limits.fit).toBe(800);
    expect(limits.max).toBeGreaterThan(limits.fit);
  });

  it('fits by height in a short, wide view (a phone turned sideways)', () => {
    const limits = zoomLimits(780, 300, 760, 400);
    expect(limits.fit).toBeCloseTo(570);
  });

  it('copes with a view that has no size yet', () => {
    const limits = zoomLimits(0, 0, 760, 400);
    expect(limits.fit).toBeGreaterThan(0);
    expect(Number.isFinite(limits.max)).toBe(true);
  });
});

describe('clampWidth', () => {
  const limits = zoomLimits(780, 300, 760, 400);
  it('keeps the map between Fit and the largest zoom', () => {
    expect(clampWidth(10, limits)).toBe(limits.fit);
    expect(clampWidth(100000, limits)).toBe(limits.max);
    expect(clampWidth(900, limits)).toBe(900);
    expect(clampWidth(Number.NaN, limits)).toBe(limits.fit);
  });
});

describe('clampOffset', () => {
  const view = { width: 800, height: 300 };
  it('centres a map smaller than the view', () => {
    expect(clampOffset({ x: -500, y: 90 }, { width: 600, height: 200 }, view)).toEqual({ x: 100, y: 50 });
  });

  it('never leaves a gap at an edge of a map bigger than the view', () => {
    const map = { width: 1600, height: 800 };
    expect(clampOffset({ x: 50, y: 20 }, map, view)).toEqual({ x: 0, y: 0 });
    expect(clampOffset({ x: -5000, y: -5000 }, map, view)).toEqual({ x: -800, y: -500 });
    expect(clampOffset({ x: -300, y: -100 }, map, view)).toEqual({ x: -300, y: -100 });
  });
});

describe('offsetAfterZoom', () => {
  it('keeps the point under the fingers in the same place', () => {
    // Map point under the fingers: 300,200 from the map's corner at 680 wide; 600,400 at double size.
    expect(offsetAfterZoom({ x: -100, y: -50 }, { x: 200, y: 150 }, 680, 1360)).toEqual({ x: -400, y: -250 });
  });
});

describe('turned view', () => {
  it('turns finger movements back a quarter turn when the view is turned', () => {
    // Turned clockwise: the view's "right" points down the screen and its "down" points left.
    expect(screenDeltaToView(0, 10, true)).toEqual({ x: 10, y: 0 });
    expect(screenDeltaToView(-10, 0, true)).toEqual({ x: 0, y: 10 });
    expect(screenDeltaToView(3, 4, false)).toEqual({ x: 3, y: 4 });
  });

  it('turns screen points into view points', () => {
    const box = { left: 0, top: 50, right: 390 };
    // Top-right corner of the box on screen is the view's top-left corner.
    expect(screenPointToView(390, 50, box, true)).toEqual({ x: 0, y: 0 });
    expect(screenPointToView(290, 150, box, true)).toEqual({ x: 100, y: 100 });
    expect(screenPointToView(10, 70, box, false)).toEqual({ x: 10, y: 20 });
  });
});
