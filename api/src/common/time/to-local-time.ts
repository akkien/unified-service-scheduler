/** A Postgres `time` column arrives as a Date on 1970-01-01 UTC; its UTC clock is the stored local time (`HH:mm`). */
export function toLocalTime(value: Date): string {
  return value.toISOString().slice(11, 16);
}
