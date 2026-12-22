import { Module } from '@nestjs/common';
import { AppointmentsController } from './appointments.controller';
import { AppointmentsRepository } from './appointments.repository';
import { BookingService } from './booking.service';

/** Booking (FR-1 – FR-3). */
@Module({
  controllers: [AppointmentsController],
  providers: [BookingService, AppointmentsRepository],
  exports: [BookingService],
})
export class AppointmentsModule {}
