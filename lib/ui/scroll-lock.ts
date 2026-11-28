// Keeps the page still behind a full-screen sheet without losing your place.
// `overflow: hidden` on <html> is not enough on phones: some browsers jump to the top when it is set,
// and iOS Safari keeps scrolling anyway. Pinning the body at its current offset works everywhere.

interface StyleLike {
  position: string;
  top: string;
  width: string;
  overflow: string;
}

interface ScrollTarget {
  scrollY: number;
  scrollTo(x: number, y: number): void;
}

const LOCK_STYLES = ['position', 'top', 'width', 'overflow'] as const;

// Returns the function that undoes the lock. restore = true puts the page back where it was;
// false (you opened another page from the sheet) leaves the new page at its top.
// rootStyle is <html>'s style: its smooth scrolling is switched off for the jump back, then put back. (The
// scrollTo({ behavior: 'instant' }) form is rejected by older Safari, which left the page at the top.)
export function lockScroll(bodyStyle: StyleLike, view: ScrollTarget, rootStyle: { scrollBehavior: string }): (restore: boolean) => void {
  const scrollY = view.scrollY;
  const before = { position: bodyStyle.position, top: bodyStyle.top, width: bodyStyle.width, overflow: bodyStyle.overflow };

  bodyStyle.position = 'fixed';
  bodyStyle.top = `-${scrollY}px`;
  bodyStyle.width = '100%';
  bodyStyle.overflow = 'hidden';

  return (restore: boolean) => {
    for (const name of LOCK_STYLES) bodyStyle[name] = before[name];
    const smoothBefore = rootStyle.scrollBehavior;
    rootStyle.scrollBehavior = 'auto';
    view.scrollTo(0, restore ? scrollY : 0);
    rootStyle.scrollBehavior = smoothBefore;
  };
}
