import { Module } from '@nestjs/common';
import { AppointmentQueryService } from './appointment-query.service';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsRepository } from './appointments.repository';
import { BookingService } from './booking.service';
import { CancellationService } from './cancellation.service';

/** Booking (FR-1 – FR-3), reads (FR-4, FR-5) and cancel (FR-6). */
@Module({
  controllers: [AppointmentsController],
  providers: [BookingService, AppointmentQueryService, CancellationService, AppointmentsRepository],
  exports: [BookingService, AppointmentsRepository],
})
export class AppointmentsModule {}
