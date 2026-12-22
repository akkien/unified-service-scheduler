import { toLocalTime } from '../../common/time/to-local-time';
import type { CustomerResponse, DealershipResponse, ServiceTypeResponse } from './dto';
import type { CustomerRow, DealershipRow, ServiceTypeRow } from './reference-data.repository';

/** Ordering comes from the repository (`ORDER BY` in SQL) — the mapper keeps it as is. */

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
