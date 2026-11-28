// Tests for the mobile sheet's scroll lock: the page stays where you scrolled and comes back to the same place.
import { describe, expect, it } from 'vitest';
import { lockScroll } from '@/lib/ui/scroll-lock';

function fakePage(scrollY: number) {
  const style = { position: '', top: '', width: '', overflow: '' };
  const root = { scrollBehavior: 'smooth' };
  const scrolls: { top: number; behaviorDuringScroll: string }[] = [];
  const view = { scrollY, scrollTo: (_x: number, y: number) => scrolls.push({ top: y, behaviorDuringScroll: root.scrollBehavior }) };
  return { style, view, scrolls, root };
}

describe('lockScroll', () => {
  it('pins the page at the current scroll position', () => {
    const page = fakePage(1200);
    lockScroll(page.style, page.view, page.root);
    expect(page.style).toEqual({ position: 'fixed', top: '-1200px', width: '100%', overflow: 'hidden' });
  });

  it('closing on the same page puts it back where it was, without a smooth scroll', () => {
    const page = fakePage(1200);
    const unlock = lockScroll(page.style, page.view, page.root);
    unlock(true);
    expect(page.style).toEqual({ position: '', top: '', width: '', overflow: '' });
    expect(page.scrolls).toEqual([{ top: 1200, behaviorDuringScroll: 'auto' }]);
    expect(page.root.scrollBehavior).toBe('smooth'); // put back afterwards
  });

  it('opening another page from the sheet starts it at the top', () => {
    const page = fakePage(800);
    lockScroll(page.style, page.view, page.root)(false);
    expect(page.scrolls).toEqual([{ top: 0, behaviorDuringScroll: 'auto' }]);
  });

  it('keeps styles the body already had', () => {
    const page = fakePage(10);
    page.style.overflow = 'auto';
    lockScroll(page.style, page.view, page.root)(true);
    expect(page.style.overflow).toBe('auto');
  });
});
