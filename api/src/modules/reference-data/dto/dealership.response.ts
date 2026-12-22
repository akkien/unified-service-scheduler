/** Opening interval of one ISO weekday (1 = Monday … 7 = Sunday) in the dealership's local time; closed days are absent (A-12). */
export interface OpeningHoursResponse {
  weekday: number;
  /** Local time `HH:mm`. */
  opensAt: string;
  /** Local time `HH:mm`. */
  closesAt: string;
}

export interface DealershipResponse {
  id: string;
  name: string;
  /** IANA time zone, e.g. `Europe/London` (A-11). */
  timeZone: string;
  openingHours: OpeningHoursResponse[];
}
