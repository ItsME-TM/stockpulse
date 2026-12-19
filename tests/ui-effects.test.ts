// Tests: the small interaction effects (number pop-in, button label swap, toast, clear-search, goal confetti, shake,
// checkbox tick). No browser here, so these check the markup each effect relies on and that every animation has a
// reduced-motion fallback and hover-only parts stay behind (hover: hover), which is what keeps them right on a phone.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import NumberPop from '@/components/NumberPop';
import { ButtonLabel } from '@/components/SubmitButton';
import FlashMessage from '@/components/FlashMessage';
import ClearableSearch from '@/components/ClearableSearch';
import GoalConfetti, { goalConfettiKey } from '@/components/GoalConfetti';

const ROOT = path.resolve(__dirname, '..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
const css = read('app/globals.css');

// The body of the last @media (prefers-reduced-motion: reduce) block that mentions a selector.
function reducedMotionBlocks(): string {
  return css
    .split('@media (prefers-reduced-motion: reduce)')
    .slice(1)
    .map((part) => part.slice(0, part.indexOf('\n}\n')))
    .join('\n');
}

describe('NumberPop', () => {
  it('reads the whole number once and animates each character', () => {
    const html = renderToStaticMarkup(createElement(NumberPop, { value: 'LKR 1,234' }));
    expect(html).toContain('<span class="sr-only">LKR 1,234</span>');
    expect(html).toContain('<span aria-hidden="true" class="number-pop">');
    // L K R, then a plain space (so a long number can wrap), then 1 , 2 3 4
    expect(html.match(/animation-delay/g)).toHaveLength(8);
    expect(html).toContain('R</span> <span');
  });

  it('caps the delay so long numbers land quickly', () => {
    const html = renderToStaticMarkup(createElement(NumberPop, { value: '1,234,567,890.12' }));
    const delays = [...html.matchAll(/animation-delay:(\d+)ms/g)].map((match) => Number(match[1]));
    expect(Math.max(...delays)).toBe(12 * 28);
  });

  it('is used for the headline numbers', () => {
    expect(read('app/page.tsx')).toContain('<NumberPop value={`LKR ${formatNumber(portfolioValue, 0)}`} />');
    expect(read('app/stocks/[symbol]/page.tsx')).toContain('<NumberPop value={formatNumber(lastClose)} />');
    expect(read('app/market/page.tsx')).toContain('<NumberPop value={formatNumber(row?.value)} />');
    expect(read('app/wealth/page.tsx')).toContain('<NumberPop value={rupees(wealth.netWorth)} />');
  });
});

describe('Button label swap', () => {
  it('shimmers only the waiting text and slides only after a change', () => {
    const idle = renderToStaticMarkup(createElement(ButtonLabel, { pending: false, animate: false, children: 'Save' }));
    expect(idle).toBe('<span><span>Save</span></span>');
    const pending = renderToStaticMarkup(createElement(ButtonLabel, { pending: true, animate: true, children: 'Saving...' }));
    expect(pending).toBe('<span class="text-swap"><span class="text-shimmer">Saving...</span></span>');
  });
});

describe('FlashMessage toast', () => {
  it('shows a success with a drawn tick and a countdown bar', () => {
    const html = renderToStaticMarkup(createElement(FlashMessage, { message: 'Saved.', tone: 'success' }));
    expect(html).toContain('class="toast-wrap "');
    expect(html).toContain('role="status"');
    expect(html).toContain('toast-draw-tick');
    expect(html).toContain('class="toast-timer" style="animation-duration:6000ms"');
    expect(html).not.toContain('toast-problem');
  });

  it('shows a problem with a shake, no countdown, and announces it', () => {
    const html = renderToStaticMarkup(createElement(FlashMessage, { message: 'Could not save.', tone: 'problem' }));
    expect(html).toContain('toast-problem');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('toast-timer');
  });

  it('renders nothing without a message', () => {
    expect(renderToStaticMarkup(createElement(FlashMessage, { message: null }))).toBe('');
  });

  it('has a finger-sized close button', () => {
    expect(css).toMatch(/\.toast-close \{\n\s+@apply[^;]*h-8 w-8/);
  });
});

describe('Clearable search', () => {
  it('hides the clear button while empty', () => {
    const html = renderToStaticMarkup(createElement(ClearableSearch, { name: 'q', placeholder: 'Search symbol or name' }));
    expect(html).toContain('name="q"');
    expect(html).toContain('aria-hidden="true" tabindex="-1"');
    expect(html).not.toContain('input-clear-shown');
  });

  it('shows the clear button when a search is filled in', () => {
    const html = renderToStaticMarkup(createElement(ClearableSearch, { name: 'q', placeholder: 'Search', defaultValue: 'JKH' }));
    expect(html).toContain('value="JKH"');
    expect(html).toContain('input-clear input-clear-shown');
    expect(html).toContain('tabindex="0"');
  });

  it('replaces the plain search box on the Screener', () => {
    const page = read('app/screener/page.tsx');
    expect(page).toContain('<ClearableSearch name="q" placeholder="Search symbol or name" defaultValue={filters.q} />');
    expect(page).not.toContain('<input name="q"');
  });
});

describe('Goal confetti', () => {
  it('draws nothing on the server (it starts in the browser, once per goal)', () => {
    expect(renderToStaticMarkup(createElement(GoalConfetti, { goalRs: 1_000_000 }))).toBe('');
    expect(goalConfettiKey(1_000_000.4)).toBe('sp-goal-confetti-1000000');
  });

  it('only appears once the goal is reached', () => {
    const section = read('components/performance/GoalSection.tsx');
    expect(section).toContain('const reached = goal !== null && goal.goalRs > 0 && startRs >= goal.goalRs;');
    expect(section).toContain('{goal && reached && <GoalConfetti goalRs={goal.goalRs} />}');
  });

  it('skips the burst for people who turn animations off', () => {
    expect(read('components/GoalConfetti.tsx')).toContain("matchMedia('(prefers-reduced-motion: reduce)').matches) return;");
  });
});

describe('Error shake', () => {
  it('shakes the sign-in card when the sign-in fails, and reset form errors', () => {
    expect(read('app/login/page.tsx')).toContain("className={`card space-y-3 ${error ? 'shake' : ''}`}");
    expect(read('components/ForgotPasswordForm.tsx')).toContain('className="shake text-sm text-down"');
    expect(read('components/ResetPasswordForm.tsx')).toContain('className="shake text-sm text-down"');
  });
});

describe('Effects on a phone', () => {
  it('turns every new animation off for reduced motion', () => {
    const reduced = reducedMotionBlocks();
    for (const selector of ['.number-pop > span', '.text-swap', '.toast-problem', '.shake', '.text-shimmer', '.toast-timer']) {
      expect(reduced).toContain(selector);
    }
  });

  it('keeps hover-only looks behind (hover: hover)', () => {
    for (const selector of ['.toast-close:hover', '.input-clear:hover', "input[type='checkbox']:hover"]) {
      const at = css.indexOf(selector);
      expect(at).toBeGreaterThan(-1);
      const before = css.slice(0, at);
      expect(before.lastIndexOf('@media (hover: hover)')).toBeGreaterThan(before.lastIndexOf('}\n  }\n'));
    }
  });

  it('draws a tick in checkboxes while keeping real checkboxes', () => {
    expect(css).toContain("input[type='checkbox']:checked::before {\n    clip-path: inset(0 0 0 0);");
    expect(css).not.toContain('accent-color: var(--accent-strong);');
  });
});
