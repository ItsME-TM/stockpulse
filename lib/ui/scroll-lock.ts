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
  scrollTo(options: { top: number; behavior: 'instant' }): void;
}

const LOCK_STYLES = ['position', 'top', 'width', 'overflow'] as const;

// Returns the function that undoes the lock. restore = true puts the page back where it was;
// false (you opened another page from the sheet) leaves the new page at its top.
export function lockScroll(bodyStyle: StyleLike, view: ScrollTarget): (restore: boolean) => void {
  const scrollY = view.scrollY;
  const before = { position: bodyStyle.position, top: bodyStyle.top, width: bodyStyle.width, overflow: bodyStyle.overflow };

  bodyStyle.position = 'fixed';
  bodyStyle.top = `-${scrollY}px`;
  bodyStyle.width = '100%';
  bodyStyle.overflow = 'hidden';

  return (restore: boolean) => {
    for (const name of LOCK_STYLES) bodyStyle[name] = before[name];
    // 'instant', so the page's smooth scrolling doesn't animate the jump back
    view.scrollTo({ top: restore ? scrollY : 0, behavior: 'instant' });
  };
}
