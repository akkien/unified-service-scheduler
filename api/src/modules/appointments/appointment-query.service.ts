import { Injectable } from '@nestjs/common';
import { type AppointmentCriteria, AppointmentsRepository } from './appointments.repository';
import type { AppointmentView } from './appointment-view';
import { AppointmentNotFoundError, DealershipNotFoundError } from './domain/errors';

/** Reads of spec FR-4 (by id) and FR-5 (list). No transaction: each answer is a single consistent query. */
@Injectable()
export class AppointmentQueryService {
  constructor(private readonly repository: AppointmentsRepository) {}

  async get(id: string): Promise<AppointmentView> {
    const appointment = await this.repository.findAppointment(id);
    if (appointment === null) throw new AppointmentNotFoundError(id);
    return appointment;
  }

  /** An unknown dealership is a `404`, so a mistyped id is not read as "no appointments"; unmatched filters give an empty list. */
  async list(criteria: AppointmentCriteria): Promise<AppointmentView[]> {
    const [exists, appointments] = await Promise.all([
      this.repository.dealershipExists(criteria.dealershipId),
      this.repository.listAppointments(criteria),
    ]);
    if (!exists) throw new DealershipNotFoundError(criteria.dealershipId);
    return appointments;
  }
}
