// Tests for the mobile sheet's scroll lock: the page can't scroll while the sheet is open, and is never moved.
import { describe, expect, it } from 'vitest';
import { lockScroll } from '@/lib/ui/scroll-lock';

describe('lockScroll', () => {
  it('stops scrolling while open and gives it back afterwards', () => {
    const root = { overflow: '' };
    const unlock = lockScroll(root);
    expect(root.overflow).toBe('hidden');
    unlock();
    expect(root.overflow).toBe('');
  });

  it('keeps the overflow the page already had', () => {
    const root = { overflow: 'auto' };
    lockScroll(root)();
    expect(root.overflow).toBe('auto');
  });
});
