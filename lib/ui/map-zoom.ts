// Zoom maths for the full-screen connections map. The map is drawn at a width in CSS pixels; its height follows from
// the drawing's own shape. "Fit" shows the whole map on screen; you can zoom in from there up to a few times larger.

export const READABLE_WIDTH = 680; // the width the map is drawn at in the phone card, where its text reads well
export const MAX_ZOOM_OVER_FIT = 4;
const MAX_WIDTH_FLOOR = 1600;

export interface ZoomLimits {
  fit: number; // map width that shows the whole map in the view
  start: number; // width it opens at
  max: number;
}

// viewWidth/viewHeight: the space the map can use. mapWidth/mapHeight: the drawing's own size (its viewBox).
export function zoomLimits(viewWidth: number, viewHeight: number, mapWidth: number, mapHeight: number): ZoomLimits {
  const safeViewWidth = Math.max(viewWidth, 1);
  const safeViewHeight = Math.max(viewHeight, 1);
  const fit = Math.max(1, Math.min(safeViewWidth, (safeViewHeight * mapWidth) / Math.max(mapHeight, 1)));
  const max = Math.max(fit * MAX_ZOOM_OVER_FIT, MAX_WIDTH_FLOOR);
  // Open at a readable size, unless the whole map already fits bigger than that (a wide screen or a turned phone).
  const start = Math.min(max, Math.max(fit, READABLE_WIDTH));
  return { fit, start, max };
}

export function clampWidth(width: number, limits: ZoomLimits): number {
  if (!Number.isFinite(width)) return limits.start;
  return Math.min(limits.max, Math.max(limits.fit, width));
}

// Keeps the point under the fingers (or the middle of the view) in place while the map changes size.
// focus: that point inside the view, in pixels from the view's top-left. Returns the new scroll position.
export function scrollAfterZoom(
  scroll: { left: number; top: number },
  focus: { x: number; y: number },
  oldWidth: number,
  newWidth: number,
): { left: number; top: number } {
  const ratio = newWidth / Math.max(oldWidth, 1);
  return {
    left: Math.max(0, (scroll.left + focus.x) * ratio - focus.x),
    top: Math.max(0, (scroll.top + focus.y) * ratio - focus.y),
  };
}
