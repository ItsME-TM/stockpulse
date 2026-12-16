// @vitest-environment jsdom
// Every chart on the Home page has a Full view button that opens the chart full screen, on every tab of the
// "Market and world" card. Renders the real components in a test browser (jsdom) with made-up prices.
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MasterCharts } from '@/components/MasterCharts';
import { PriceChart } from '@/components/PriceChart';
import type { MasterData } from '@/lib/market/master-charts';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom lays nothing out, so give every box a phone-sized width and height.
  class FakeResizeObserver {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) {
      this.callback([{ target, contentRect: { width: 380, height: 400 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 400 });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 380 });
  window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});

const dates = Array.from({ length: 250 }, (_, i) => new Date(Date.UTC(2025, 11, 1) + i * 86_400_000).toISOString().slice(0, 10));
const wave = (base: number, size: number, speed: number) => dates.map((_, i) => Math.round((base + size * Math.sin(i / speed)) * 100) / 100);
const data: MasterData = {
  dates,
  aspi: wave(16000, 600, 17),
  sl20: wave(4800, 200, 13),
  foreignNet: dates.map((_, i) => Math.round(Math.sin(i / 3) * 4e8)),
  world: { brent: wave(70, 6, 9), usd_lkr: wave(300, 4, 30), gold: wave(2600, 120, 21), wheat: wave(540, 30, 11), coal: wave(110, 8, 15) },
  stocks: [{ stockId: 1, symbol: 'JKH.N0000', sector: 'Diversified', driver: 'brent', driverWhy: null, closes: wave(20, 2, 8) }],
};

let root: Root | null = null;
function mount(element: ReturnType<typeof createElement>): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(element));
  return host;
}
function press(element: Element | undefined) {
  expect(element).toBeTruthy();
  act(() => (element as HTMLElement).click());
}
const buttons = (scope: ParentNode) => [...scope.querySelectorAll('button')];
const dialog = () => document.body.querySelector('[role="dialog"]');

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Home page full views', () => {
  it('index chart (ASPI, S&P SL20) opens full screen', () => {
    const host = mount(createElement(PriceChart, { compact: true, valueLabel: 'ASPI', fullTitle: 'ASPI', points: dates.map((date, i) => ({ date, close: data.aspi[i] as number })) }));
    press(buttons(host).find((button) => button.getAttribute('aria-label') === 'Full view: ASPI'));
    expect(dialog()?.querySelector('svg')).toBeTruthy();
  });

  it('Market and world: the Full view button sits by the chart title and opens each tab', () => {
    const host = mount(createElement(MasterCharts, { data }));
    const title = host.querySelector('h3');
    expect(title?.textContent).toBe('ASPI vs world prices');
    // Same row as the chart's own title, so it reads as this chart's button.
    const open = title?.parentElement?.querySelector('button[aria-label^="Full view"]');
    expect(open?.getAttribute('aria-label')).toBe('Full view: Market and world: ASPI vs world prices');
    press(open ?? undefined);
    expect(dialog()?.querySelector('svg')).toBeTruthy();

    const tabs: [string, string][] = [
      ['Drivers', 'svg'],
      ['Your stock', 'svg'],
      ['ASPI in $ and gold', 'svg'],
      ['What moves with what', '[role="cell"]'],
      ['World prices', 'svg'],
    ];
    for (const [tab, drawn] of tabs) {
      press(buttons(dialog()!).find((button) => button.textContent?.trim() === tab));
      expect(dialog()?.querySelector(drawn), tab).toBeTruthy();
    }
  });
});
