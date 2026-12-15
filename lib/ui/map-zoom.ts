// Pan and zoom maths for the full-screen connections map. The map is drawn at a width in CSS pixels (its height follows
// from the drawing's own shape) and moved inside the view by an offset. It opens at "Fit", showing the whole map; you
// can zoom in from there to a few times larger.
// On a phone held upright the whole view is turned a quarter turn clockwise, so the map gets the long side of the
// screen. Finger movements on the screen are then turned the other way before they move the map.

export const MAX_ZOOM_OVER_FIT = 4;
const MAX_WIDTH_FLOOR = 1600;

export interface ZoomLimits {
  fit: number; // map width that shows the whole map in the view (it opens at this)
  max: number;
}

export interface Point {
  x: number;
  y: number;
}

// viewWidth/viewHeight: the space the map can use. mapWidth/mapHeight: the drawing's own size (its viewBox).
export function zoomLimits(viewWidth: number, viewHeight: number, mapWidth: number, mapHeight: number): ZoomLimits {
  const safeViewWidth = Math.max(viewWidth, 1);
  const safeViewHeight = Math.max(viewHeight, 1);
  const fit = Math.max(1, Math.min(safeViewWidth, (safeViewHeight * mapWidth) / Math.max(mapHeight, 1)));
  return { fit, max: Math.max(fit * MAX_ZOOM_OVER_FIT, MAX_WIDTH_FLOOR) };
}

export function clampWidth(width: number, limits: ZoomLimits): number {
  if (!Number.isFinite(width)) return limits.fit;
  return Math.min(limits.max, Math.max(limits.fit, width));
}

// Where the map's top-left corner may sit: centred along a side where the map is smaller than the view, otherwise
// never leaving a gap at either edge.
export function clampOffset(offset: Point, map: { width: number; height: number }, view: { width: number; height: number }): Point {
  const along = (value: number, mapSize: number, viewSize: number) =>
    mapSize <= viewSize ? (viewSize - mapSize) / 2 : Math.min(0, Math.max(viewSize - mapSize, value));
  return { x: along(offset.x, map.width, view.width), y: along(offset.y, map.height, view.height) };
}

// Keeps the map point under `focus` (a point in the view) in the same place while the map goes from oldWidth to newWidth.
export function offsetAfterZoom(offset: Point, focus: Point, oldWidth: number, newWidth: number): Point {
  const ratio = newWidth / Math.max(oldWidth, 1);
  return { x: focus.x - (focus.x - offset.x) * ratio, y: focus.y - (focus.y - offset.y) * ratio };
}

// A finger movement on the screen, as a movement inside the view (turned back a quarter turn when the view is turned).
export function screenDeltaToView(dx: number, dy: number, turned: boolean): Point {
  return turned ? { x: dy, y: 0 - dx } : { x: dx, y: dy }; // 0 - dx, not -dx, so no movement stays 0 and not -0
}

// A point on the screen, as a point inside the view. box: the view's box on the screen (getBoundingClientRect).
export function screenPointToView(
  clientX: number,
  clientY: number,
  box: { left: number; top: number; right: number },
  turned: boolean,
): Point {
  return turned ? { x: clientY - box.top, y: box.right - clientX } : { x: clientX - box.left, y: clientY - box.top };
}
