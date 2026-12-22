import type { Clock } from './clock';

/** Deterministic clock for tests: time only moves when the test moves it. */
export class FixedClock implements Clock {
  private current: Date;

  constructor(instant: Date) {
    this.current = new Date(instant.getTime());
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  set(instant: Date): void {
    this.current = new Date(instant.getTime());
  }

  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}
