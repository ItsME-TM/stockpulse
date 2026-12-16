'use client';

// TEMPORARY check page with made-up numbers (not for merging): renders the Home charts so their full views can be tried.
import { MasterCharts } from '@/components/MasterCharts';
import { PriceChart } from '@/components/PriceChart';
import type { MasterData } from '@/lib/market/master-charts';

const DAYS = 250;
const dates = Array.from({ length: DAYS }, (_, i) => new Date(Date.UTC(2025, 11, 1) + i * 86_400_000).toISOString().slice(0, 10));
const wave = (base: number, amp: number, speed: number) => dates.map((_, i) => Math.round((base + amp * Math.sin(i / speed) + i * amp * 0.004) * 100) / 100);

const data: MasterData = {
  dates,
  aspi: wave(16000, 600, 17),
  sl20: wave(4800, 200, 13),
  foreignNet: dates.map((_, i) => Math.round(Math.sin(i / 3) * 4e8)),
  world: { brent: wave(70, 6, 9), usd_lkr: wave(300, 4, 30), gold: wave(2600, 120, 21), wheat: wave(540, 30, 11), coal: wave(110, 8, 15) },
  stocks: [{ stockId: 1, symbol: 'JKH.N0000', sector: 'Diversified', driver: 'brent', driverWhy: null, closes: wave(20, 2, 8) }],
};

export default function ChartCheck() {
  return (
    <div className="space-y-6 p-4">
      <div className="card">
        <PriceChart compact valueLabel="ASPI" fullTitle="ASPI" points={dates.map((date, i) => ({ date, close: data.aspi[i] as number }))} />
      </div>
      <MasterCharts data={data} />
    </div>
  );
}
