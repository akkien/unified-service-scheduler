/**
 * Deterministic reference data (spec A-04, A-05; context/features/seed-data-spec.md).
 * IDs MUST match the variables in docs/api/examples.http — test/db/seed.int-spec.ts fails if they drift.
 */

/** `<prefix>0000000-0000-4000-8000-00000000000N` — prefix 1 dealership, 2 service type, 3 customer, 4 vehicle, 5 bay, 6 technician. */
function seedId(prefix: number, n: number): string {
  return `${String(prefix)}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export const SEED_IDS = {
  dealershipNorthside: seedId(1, 1),
  dealershipRiverside: seedId(1, 2),
  svcOil: seedId(2, 1),
  svcBrake: seedId(2, 2),
  svcTyre: seedId(2, 3),
  svcEvBattery: seedId(2, 4),
  customer1: seedId(3, 1),
  customer2: seedId(3, 2),
  vehicle1: seedId(4, 1),
  vehicle2: seedId(4, 2),
  vehicle3: seedId(4, 3),
  vehicle4: seedId(4, 4),
  northsideBay1: seedId(5, 1),
  northsideBay2: seedId(5, 2),
  riversideBay1: seedId(5, 3),
  northsideTech1: seedId(6, 1),
  northsideTech2: seedId(6, 2),
  riversideTech1: seedId(6, 3),
} as const;

const ID = SEED_IDS;

export const DEALERSHIPS = [
  { id: ID.dealershipNorthside, name: 'Northside Motors', timeZone: 'Europe/London' },
  { id: ID.dealershipRiverside, name: 'Riverside Auto', timeZone: 'Europe/London' },
];

/** ISO weekday 1 (Mon) – 7 (Sun), local time "HH:MM"; a missing weekday means closed (A-12). */
const WEEKDAYS = [1, 2, 3, 4, 5];
export const OPENING_HOURS = [
  ...WEEKDAYS.map((weekday) => ({
    dealershipId: ID.dealershipNorthside,
    weekday,
    opensAt: '08:00',
    closesAt: '18:00',
  })),
  { dealershipId: ID.dealershipNorthside, weekday: 6, opensAt: '08:00', closesAt: '12:00' },
  ...WEEKDAYS.map((weekday) => ({
    dealershipId: ID.dealershipRiverside,
    weekday,
    opensAt: '08:00',
    closesAt: '17:00',
  })),
];

export const SERVICE_TYPES = [
  { id: ID.svcOil, code: 'OIL_SERVICE', name: 'Oil service', durationMinutes: 60 },
  { id: ID.svcBrake, code: 'BRAKE_INSPECTION', name: 'Brake inspection', durationMinutes: 90 },
  { id: ID.svcTyre, code: 'TYRE_REPLACEMENT', name: 'Tyre replacement', durationMinutes: 45 },
  { id: ID.svcEvBattery, code: 'EV_BATTERY_CHECK', name: 'EV battery check', durationMinutes: 120 },
];

export const SERVICE_BAYS = [
  { id: ID.northsideBay1, dealershipId: ID.dealershipNorthside, code: 'BAY-01', name: 'Bay 1' },
  { id: ID.northsideBay2, dealershipId: ID.dealershipNorthside, code: 'BAY-02', name: 'Bay 2' },
  { id: ID.riversideBay1, dealershipId: ID.dealershipRiverside, code: 'BAY-01', name: 'Bay 1' },
];

export const TECHNICIANS = [
  {
    id: ID.northsideTech1,
    dealershipId: ID.dealershipNorthside,
    code: 'TECH-01',
    name: 'Alex Morgan',
  },
  {
    id: ID.northsideTech2,
    dealershipId: ID.dealershipNorthside,
    code: 'TECH-02',
    name: 'Sam Patel',
  },
  {
    id: ID.riversideTech1,
    dealershipId: ID.dealershipRiverside,
    code: 'TECH-01',
    name: 'Jordan Lee',
  },
];

/** Northside: no technician is qualified for EV_BATTERY_CHECK (AC-08) and TECH-02 cannot do BRAKE_INSPECTION (AC-06). */
export const QUALIFICATIONS = [
  { technicianId: ID.northsideTech1, serviceTypeId: ID.svcOil },
  { technicianId: ID.northsideTech1, serviceTypeId: ID.svcBrake },
  { technicianId: ID.northsideTech1, serviceTypeId: ID.svcTyre },
  { technicianId: ID.northsideTech2, serviceTypeId: ID.svcOil },
  { technicianId: ID.northsideTech2, serviceTypeId: ID.svcTyre },
  ...[ID.svcOil, ID.svcBrake, ID.svcTyre, ID.svcEvBattery].map((serviceTypeId) => ({
    technicianId: ID.riversideTech1,
    serviceTypeId,
  })),
];

/** Fictional people, reserved example.com domain, made-up VINs — no real personal data. */
export const CUSTOMERS = [
  { id: ID.customer1, name: 'Ada Lovelace', email: 'ada.lovelace@example.com' },
  { id: ID.customer2, name: 'Grace Hopper', email: 'grace.hopper@example.com' },
];

export const VEHICLES = [
  {
    id: ID.vehicle1,
    customerId: ID.customer1,
    vin: 'WVWZZZ1KZDEMO0001',
    make: 'Volkswagen',
    model: 'Golf',
  },
  {
    id: ID.vehicle2,
    customerId: ID.customer1,
    vin: 'WVWZZZ6RZDEMO0002',
    make: 'Volkswagen',
    model: 'Polo',
  },
  {
    id: ID.vehicle3,
    customerId: ID.customer2,
    vin: 'WBA3A5C5DEMO00003',
    make: 'BMW',
    model: '3 Series',
  },
  {
    id: ID.vehicle4,
    customerId: ID.customer2,
    vin: '5YJ3E1EADEMO00004',
    make: 'Tesla',
    model: 'Model 3',
  },
];
