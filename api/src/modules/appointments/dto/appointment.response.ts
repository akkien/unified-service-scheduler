import type { AppointmentStatus, AppointmentView, AssignedResource } from '../appointment-view';

/** Appointment resource (spec FR-1, FR-4, FR-5; reused by FR-6). Instants are ISO-8601 UTC `Z`, plus the dealership time zone (A-11). */
export interface AppointmentResponse {
  id: string;
  status: AppointmentStatus;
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

export function toAppointmentResponse(appointment: AppointmentView): AppointmentResponse {
  return {
    id: appointment.id,
    status: appointment.status,
    dealershipId: appointment.dealershipId,
    customerId: appointment.customerId,
    vehicleId: appointment.vehicleId,
    serviceTypeId: appointment.serviceTypeId,
    serviceBay: { ...appointment.serviceBay },
    technician: { ...appointment.technician },
    startTime: appointment.startTime.toISOString(),
    endTime: appointment.endTime.toISOString(),
    timeZone: appointment.timeZone,
    createdAt: appointment.createdAt.toISOString(),
    cancelledAt: appointment.cancelledAt?.toISOString() ?? null,
  };
}
