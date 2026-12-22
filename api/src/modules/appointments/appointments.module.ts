import { Module } from '@nestjs/common';
import { AppointmentsRepository } from './appointments.repository';
import { BookingService } from './booking.service';

/** Booking (FR-1 – FR-3). The HTTP controller is added by `booking-endpoint`. */
@Module({
  providers: [BookingService, AppointmentsRepository],
  exports: [BookingService],
})
export class AppointmentsModule {}
