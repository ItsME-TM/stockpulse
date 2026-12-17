// Runs AI work as a pool of lanes instead of waves. In waves (PR 21) two stocks started together and the next two
// waited for the slower one, so one slow free model held up both lanes: ~2 stocks a minute on 2026-12-17.
// Here each lane takes the next stock as soon as its last one is done. Race starts stay at least MIN_RACE_GAP_MS
// apart across all lanes, so requests stay under OpenRouter's free limit (3 models a race, ~20 requests a minute).
import { Deadline } from './deadline';
import { MIN_RACE_GAP_MS } from './ai-pace';

export interface Clock {
  now(): number;
  sleep(milliseconds: number): Promise<void>;
}

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

// Hands out race start times, one at a time, at least `gapMs` apart.
// next() resolves true at the lane's start time, or false when the deadline would leave less than
// `minUsefulMs` at that time (a race started then would most likely be cut off and wasted).
export class RaceGate {
  private nextStartAt: number | null = null;

  constructor(
    private readonly deadline: Pick<Deadline, 'msLeft'>,
    private readonly minUsefulMs: number,
    private readonly gapMs: number = MIN_RACE_GAP_MS,
    private readonly clock: Clock = realClock,
  ) {}

  // The slot is reserved before any await, so two lanes never get the same start time.
  async next(): Promise<boolean> {
    const now = this.clock.now();
    const startAt = this.nextStartAt === null ? now : Math.max(now, this.nextStartAt);
    const wait = startAt - now;
    if (this.deadline.msLeft() - wait < this.minUsefulMs) return false;
    this.nextStartAt = startAt + this.gapMs;
    if (wait > 0) await this.clock.sleep(wait);
    return true;
  }
}

// Works through `items` with up to `lanes` at a time, in order. A lane stops taking new items once shouldStop() is true;
// items already started finish. `work` must not throw (a thrown error would stop only its own lane).
export async function runPool<T>(items: T[], lanes: number, work: (item: T) => Promise<void>, shouldStop: () => boolean = () => false): Promise<void> {
  let nextIndex = 0;
  const lane = async () => {
    while (!shouldStop() && nextIndex < items.length) {
      const item = items[nextIndex];
      nextIndex += 1;
      try {
        await work(item);
      } catch {
        // one item's failure must not stop the others
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, items.length)) }, lane));
}

// Waits for `work`, but no longer than `limitMs`. Returns true if it finished, false if the limit came first
// (then `onLimit` runs, e.g. to cancel the AI calls still waiting). Work saved before the limit stays saved.
export async function finishWithin(work: Promise<unknown>, limitMs: number, onLimit: () => void, clock: Clock = realClock): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<false>((resolve) => {
    if (clock === realClock) {
      timer = setTimeout(() => resolve(false), Math.max(0, limitMs));
    } else {
      void clock.sleep(Math.max(0, limitMs)).then(() => resolve(false));
    }
  });
  const finished = await Promise.race([work.then(() => true as const, () => true as const), limit]);
  if (timer) clearTimeout(timer);
  if (!finished) onLimit();
  return finished;
}
