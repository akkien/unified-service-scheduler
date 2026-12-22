import { Module } from '@nestjs/common';
import { AppointmentQueryService } from './appointment-query.service';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsRepository } from './appointments.repository';
import { BookingService } from './booking.service';

/** Booking (FR-1 – FR-3) and reads (FR-4, FR-5). */
@Module({
  controllers: [AppointmentsController],
  providers: [BookingService, AppointmentQueryService, AppointmentsRepository],
  exports: [BookingService],
})
export class AppointmentsModule {}
