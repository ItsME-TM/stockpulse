// Tests for the mobile sheet's scroll lock: the page stays where you scrolled and comes back to the same place.
import { describe, expect, it } from 'vitest';
import { lockScroll } from '@/lib/ui/scroll-lock';

function fakePage(scrollY: number) {
  const style = { position: '', top: '', width: '', overflow: '' };
  const scrolls: { top: number; behavior: string }[] = [];
  const view = { scrollY, scrollTo: (options: { top: number; behavior: 'instant' }) => scrolls.push(options) };
  return { style, view, scrolls };
}

describe('lockScroll', () => {
  it('pins the page at the current scroll position', () => {
    const page = fakePage(1200);
    lockScroll(page.style, page.view);
    expect(page.style).toEqual({ position: 'fixed', top: '-1200px', width: '100%', overflow: 'hidden' });
  });

  it('closing on the same page puts it back where it was, without a smooth scroll', () => {
    const page = fakePage(1200);
    const unlock = lockScroll(page.style, page.view);
    unlock(true);
    expect(page.style).toEqual({ position: '', top: '', width: '', overflow: '' });
    expect(page.scrolls).toEqual([{ top: 1200, behavior: 'instant' }]);
  });

  it('opening another page from the sheet starts it at the top', () => {
    const page = fakePage(800);
    lockScroll(page.style, page.view)(false);
    expect(page.scrolls).toEqual([{ top: 0, behavior: 'instant' }]);
  });

  it('keeps styles the body already had', () => {
    const page = fakePage(10);
    page.style.overflow = 'auto';
    lockScroll(page.style, page.view)(true);
    expect(page.style.overflow).toBe('auto');
  });
});
