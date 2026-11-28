// Stops the page behind the "More" sheet from scrolling while the sheet is open, without moving it.
// An earlier version pinned <body> with position: fixed and a negative top. On iPhone Safari the sheet was then
// drawn against the shifted page, so it opened near the top of the screen, cropped. overflow: hidden on <html>
// leaves the page exactly where it is (iOS 16+ respects it for touch scrolling) and needs no scroll restore.

interface RootStyle {
  overflow: string;
}

// Returns the function that undoes the lock.
export function lockScroll(rootStyle: RootStyle): () => void {
  const before = rootStyle.overflow;
  rootStyle.overflow = 'hidden';
  return () => {
    rootStyle.overflow = before;
  };
}
