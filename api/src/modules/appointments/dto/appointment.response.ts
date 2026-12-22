import type { AssignedResource, BookedAppointment } from '../booked-appointment';

/** Appointment resource (spec FR-1; reused by FR-4 / FR-6). Instants are ISO-8601 UTC `Z`, plus the dealership time zone (A-11). */
export interface AppointmentResponse {
  id: string;
  status: 'CONFIRMED' | 'CANCELLED';
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceTypeId: string;
  serviceBay: AssignedResource;
  technician: AssignedResource;
  startTime: string;
  endTime: string;
  timeZone: string;
  createdAt: string;
  cancelledAt: string | null;
}

export function toAppointmentResponse(booked: BookedAppointment): AppointmentResponse {
  return {
    id: booked.id,
    status: booked.status,
    dealershipId: booked.dealershipId,
    customerId: booked.customerId,
    vehicleId: booked.vehicleId,
    serviceTypeId: booked.serviceTypeId,
    serviceBay: { ...booked.serviceBay },
    technician: { ...booked.technician },
    startTime: booked.startTime.toISOString(),
    endTime: booked.endTime.toISOString(),
    timeZone: booked.timeZone,
    createdAt: booked.createdAt.toISOString(),
    cancelledAt: null,
  };
}
