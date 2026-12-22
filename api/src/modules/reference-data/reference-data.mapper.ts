import type { CustomerResponse, DealershipResponse, ServiceTypeResponse } from './dto';
import type { CustomerRow, DealershipRow, ServiceTypeRow } from './reference-data.repository';

/** Ordering comes from the repository (`ORDER BY` in SQL) — the mapper keeps it as is. */

/** A Postgres `time` column arrives as a Date on 1970-01-01 UTC; its UTC clock is the stored local time. */
export function toLocalTime(value: Date): string {
  return value.toISOString().slice(11, 16);
}

export function toDealershipResponse(row: DealershipRow): DealershipResponse {
  return {
    id: row.id,
    name: row.name,
    timeZone: row.timeZone,
    openingHours: row.openingHours.map((hours) => ({
      weekday: hours.weekday,
      opensAt: toLocalTime(hours.opensAt),
      closesAt: toLocalTime(hours.closesAt),
    })),
  };
}

export function toServiceTypeResponse(row: ServiceTypeRow): ServiceTypeResponse {
  return { id: row.id, code: row.code, name: row.name, durationMinutes: row.durationMinutes };
}

/** Email is deliberately not mapped (A-02). */
export function toCustomerResponse(row: CustomerRow): CustomerResponse {
  return {
    id: row.id,
    name: row.name,
    vehicles: [...row.vehicles]
      .sort((a, b) => a.vin.localeCompare(b.vin))
      .map((vehicle) => ({
        id: vehicle.id,
        vin: vehicle.vin,
        make: vehicle.make,
        model: vehicle.model,
      })),
  };
}
