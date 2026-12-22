/** Source of "now" (ADR-0007). Domain code receives a Clock instead of calling `new Date()`. */
export interface Clock {
  now(): Date;
}

/** Nest injection token for the Clock provider: `@Inject(CLOCK) clock: Clock`. */
export const CLOCK = Symbol('CLOCK');
