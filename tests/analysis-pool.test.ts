// Tests: stock analysis runs as a pool of lanes (no waiting for the slowest stock of a pair), race starts stay
// 9 s apart across lanes, and the job always hands back before Vercel's 300 s limit.
import { describe, expect, it } from 'vitest';
import { type Clock, finishWithin, RaceGate, runPool } from '@/lib/jobs/ai-pool';
import { MIN_RACE_GAP_MS } from '@/lib/jobs/ai-pace';

// A clock that only moves when every lane is waiting, so a 5-minute run takes milliseconds to test.
class VirtualClock implements Clock {
  private time = 0;
  private timers: { at: number; resolve: () => void }[] = [];
  now(): number {
    return this.time;
  }
  sleep(milliseconds: number): Promise<void> {
    return new Promise((resolve) => this.timers.push({ at: this.time + Math.max(0, milliseconds), resolve }));
  }
  // Runs until `work` settles: lets pending promises run, then jumps to the next timer.
  async runUntil(work: Promise<unknown>): Promise<void> {
    let settled = false;
    void work.then(
      () => (settled = true),
      () => (settled = true),
    );
    for (let step = 0; step < 100_000; step++) {
      for (let tick = 0; tick < 20; tick++) await Promise.resolve();
      await new Promise((resolve) => setImmediate(resolve));
      if (settled) return;
      this.timers.sort((a, b) => a.at - b.at);
      const next = this.timers.shift();
      if (!next) throw new Error('stuck: nothing left to wait for');
      this.time = next.at;
      next.resolve();
    }
  }
}

class VirtualDeadline {
  constructor(
    private readonly clock: VirtualClock,
    private readonly endsAt: number,
  ) {}
  msLeft(): number {
    return Math.max(0, this.endsAt - this.clock.now());
  }
}

describe('RaceGate', () => {
  it('starts the first race at once and spaces the next ones 9 s apart across lanes', async () => {
    const clock = new VirtualClock();
    const gate = new RaceGate(new VirtualDeadline(clock, 255_000), 45_000, MIN_RACE_GAP_MS, clock);
    const starts: number[] = [];
    const lanes = [0, 1, 2, 3].map(async () => {
      if (await gate.next()) starts.push(clock.now());
    });
    await clock.runUntil(Promise.all(lanes));
    expect(starts).toEqual([0, 9_000, 18_000, 27_000]);
  });

  it('does not start a race that would begin with less than 45 s left', async () => {
    const clock = new VirtualClock();
    const gate = new RaceGate(new VirtualDeadline(clock, 60_000), 45_000, MIN_RACE_GAP_MS, clock);
    const results: boolean[] = [];
    const lanes = [0, 1, 2].map(async () => {
      results.push(await gate.next());
    });
    await clock.runUntil(Promise.all(lanes));
    // starts at 0 s and 9 s fit (60 and 51 s left); the third would start at 18 s with 42 s left
    expect(results.filter(Boolean)).toHaveLength(2);
  });

  it('keeps OpenRouter requests under ~20 a minute with 3 models per race', () => {
    expect((60_000 / MIN_RACE_GAP_MS) * 3).toBeLessThanOrEqual(20);
  });
});

describe('runPool', () => {
  it('takes items in order and never runs more than the lane count at once', async () => {
    const clock = new VirtualClock();
    const started: number[] = [];
    let running = 0;
    let most = 0;
    const work = runPool([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      started.push(item);
      running += 1;
      most = Math.max(most, running);
      await clock.sleep(item * 1_000);
      running -= 1;
    });
    await clock.runUntil(work);
    expect(started).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(most).toBe(3);
  });

  it('lets other lanes carry on while one item is slow', async () => {
    const clock = new VirtualClock();
    const finishedAt: Record<string, number> = {};
    const work = runPool(['slow', 'a', 'b', 'c'], 2, async (item) => {
      await clock.sleep(item === 'slow' ? 100_000 : 10_000);
      finishedAt[item] = clock.now();
    });
    await clock.runUntil(work);
    expect(finishedAt.c).toBe(30_000); // a, b, c one after another in the second lane, not held up by 'slow'
    expect(finishedAt.slow).toBe(100_000);
  });

  it('stops taking new items once told to stop, and one failing item does not stop the rest', async () => {
    const clock = new VirtualClock();
    const done: number[] = [];
    let stop = false;
    const work = runPool(
      [1, 2, 3, 4, 5],
      1,
      async (item) => {
        if (item === 2) throw new Error('boom');
        await clock.sleep(1_000);
        done.push(item);
        if (item === 3) stop = true;
      },
      () => stop,
    );
    await clock.runUntil(work);
    expect(done).toEqual([1, 3]);
  });
});

describe('finishWithin', () => {
  it('returns true when the work finishes first', async () => {
    let limited = false;
    expect(await finishWithin(Promise.resolve(), 1_000, () => (limited = true))).toBe(true);
    expect(limited).toBe(false);
  });

  it('hands back at the limit even if the work never finishes, and runs onLimit', async () => {
    let limited = false;
    const never = new Promise(() => {});
    expect(await finishWithin(never, 20, () => (limited = true))).toBe(false);
    expect(limited).toBe(true);
  });
});

// A simulated evening: 22 stocks, each 3-model race answering in 15-60 s. Compares the old waves of 2 (each wave
// waits for its slower stock, waves 18 s apart) with the new pool of 4 (race starts 9 s apart).
describe('simulated evening run', () => {
  const RACE_SECONDS = [22, 35, 18, 60, 25, 40, 30, 15, 50, 20, 28, 45, 19, 33, 55, 24, 38, 16, 42, 27, 31, 21];
  const WORK_MS = 255_000;
  const MIN_LEFT_MS = 45_000;

  async function oldWaves(): Promise<{ doneIn255s: number; allDoneAt: number }> {
    const clock = new VirtualClock();
    let done = 0;
    let doneIn255s = 0;
    const run = (async () => {
      let lastWaveAt: number | null = null;
      for (let start = 0; start < RACE_SECONDS.length; start += 2) {
        if (lastWaveAt !== null) await clock.sleep(Math.max(0, lastWaveAt + 2 * MIN_RACE_GAP_MS - clock.now()));
        lastWaveAt = clock.now();
        await Promise.all(
          RACE_SECONDS.slice(start, start + 2).map(async (seconds) => {
            await clock.sleep(seconds * 1_000);
            done += 1;
            if (clock.now() <= WORK_MS) doneIn255s += 1;
          }),
        );
      }
    })();
    await clock.runUntil(run);
    return { doneIn255s, allDoneAt: clock.now() };
  }

  async function newPool(deadlineMs: number): Promise<{ done: number; allDoneAt: number }> {
    const clock = new VirtualClock();
    const gate = new RaceGate(new VirtualDeadline(clock, deadlineMs), MIN_LEFT_MS, MIN_RACE_GAP_MS, clock);
    let done = 0;
    const run = runPool(
      RACE_SECONDS.map((seconds, index) => ({ seconds, index })),
      4,
      async ({ seconds }) => {
        if (!(await gate.next())) return;
        await clock.sleep(seconds * 1_000);
        done += 1;
      },
    );
    await clock.runUntil(run);
    return { done, allDoneAt: clock.now() };
  }

  it('finishes all 22 stocks in one round with the pool, where waves of 2 needed more than one', async () => {
    const before = await oldWaves();
    const after = await newPool(10 * 60_000);
    const oneRound = await newPool(WORK_MS);
    expect(before.doneIn255s).toBeLessThan(22); // the old way could not fit them in one 255 s window
    expect(oneRound.done).toBe(22);
    expect(after.allDoneAt).toBeLessThan(before.allDoneAt / 1.5);
    // eslint-disable-next-line no-console
    console.log(
      `        simulated: waves of 2 -> ${before.doneIn255s}/22 in 255 s, all done at ${Math.round(before.allDoneAt / 1000)} s; ` +
        `pool of 4 -> all done at ${Math.round(after.allDoneAt / 1000)} s`,
    );
  });
});
