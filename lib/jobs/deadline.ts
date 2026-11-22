// Vercel kills a function at its maxDuration (60s on the free plan). Slow free LLMs can take 30-60s per
// call, so jobs check the time before starting slow work and return `remaining` instead of being killed
// half-way (which showed up as FUNCTION_INVOCATION_TIMEOUT). The scheduler then calls them again.
const DEFAULT_JOB_TIME_MS = 50_000; // leaves ~10s of the 60s limit for startup and the final DB writes

export class OutOfTimeError extends Error {
  constructor() {
    super('job time limit reached; the next run continues');
  }
}

export class Deadline {
  private readonly endsAt: number;

  constructor(durationMs: number = DEFAULT_JOB_TIME_MS) {
    this.endsAt = Date.now() + durationMs;
  }

  msLeft(): number {
    return Math.max(0, this.endsAt - Date.now());
  }

  hasTimeFor(milliseconds: number): boolean {
    return this.msLeft() >= milliseconds;
  }
}
