/** A resource assigned to an appointment (A-09). */
export interface AssignedResource {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

/** Result of a successful booking (FR-1); the HTTP shape is defined in `booking-endpoint`. Times are UTC instants. */
export interface BookedAppointment {
  readonly id: string;
  readonly dealershipId: string;
  readonly customerId: string;
  readonly vehicleId: string;
  readonly serviceTypeId: string;
  readonly serviceBay: AssignedResource;
  readonly technician: AssignedResource;
  readonly startTime: Date;
  readonly endTime: Date;
  readonly status: 'CONFIRMED';
  readonly createdAt: Date;
  /** Dealership IANA time zone, returned with UTC times (A-11, ADR-0007). */
  readonly timeZone: string;
}
