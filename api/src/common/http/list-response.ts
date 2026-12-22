/** Envelope for every list endpoint (spec §5: `{ "data": [ … ] }`, room for pagination later). */
export interface ListResponse<T> {
  data: T[];
}

export function toListResponse<T>(items: T[]): ListResponse<T> {
  return { data: items };
}
