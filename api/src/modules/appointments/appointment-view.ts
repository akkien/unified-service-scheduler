/** A resource assigned to an appointment (A-09). */
export interface AssignedResource {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

export const APPOINTMENT_STATUSES = ['CONFIRMED', 'CANCELLED'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export function isAppointmentStatus(value: string): value is AppointmentStatus {
  return (APPOINTMENT_STATUSES as readonly string[]).includes(value);
}

/** A stored appointment as read back (FR-4, FR-5); the HTTP shape is `AppointmentResponse`. Times are UTC instants. */
export interface AppointmentView {
  readonly id: string;
  readonly dealershipId: string;
  readonly customerId: string;
  readonly vehicleId: string;
  readonly serviceTypeId: string;
  readonly serviceBay: AssignedResource;
  readonly technician: AssignedResource;
  readonly startTime: Date;
  readonly endTime: Date;
  readonly status: AppointmentStatus;
  readonly createdAt: Date;
  readonly cancelledAt: Date | null;
  /** Dealership IANA time zone, returned with UTC times (A-11, ADR-0007). */
  readonly timeZone: string;
}

/** Result of a successful booking (FR-1): always `CONFIRMED` (A-16), never cancelled. */
export interface BookedAppointment extends AppointmentView {
  readonly status: 'CONFIRMED';
  readonly cancelledAt: null;
}
