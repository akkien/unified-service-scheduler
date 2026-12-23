import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';
import { Metrics } from '../../observability/metrics/metrics';
import type { AppointmentView } from './appointment-view';
import { AppointmentsRepository } from './appointments.repository';
import {
  AppointmentAlreadyCancelledError,
  AppointmentAlreadyStartedError,
  AppointmentNotFoundError,
} from './domain/errors';

/**
 * Cancel (spec FR-6). The database decides: one conditional update changes the row only if it is still `CONFIRMED` and starts
 * after now (ADR-0003), so two concurrent cancels cannot both succeed (AC-21). The re-read afterwards only builds the response
 * or chooses the error; it never decides whether to write.
 */
@Injectable()
export class CancellationService {
  constructor(
    private readonly repository: AppointmentsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly metrics: Metrics,
  ) {}

  async cancel(id: string): Promise<AppointmentView> {
    const cancelled = await this.repository.cancelAppointment(id, this.clock.now());
    const appointment = await this.repository.findAppointment(id);
    if (appointment === null) throw new AppointmentNotFoundError(id);
    if (cancelled) {
      this.metrics.appointmentCancelled(); // AC-24: only a cancel that changed the row
      return appointment;
    }
    // Cancelled wins over started: a cancelled appointment is final (spec FR-6).
    if (appointment.status === 'CANCELLED') throw new AppointmentAlreadyCancelledError();
    throw new AppointmentAlreadyStartedError();
  }
}
