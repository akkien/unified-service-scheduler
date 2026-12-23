import { FixedClock } from '../../common/clock/fixed-clock';
import type { Metrics } from '../../observability/metrics/metrics';
import type { AppointmentView } from './appointment-view';
import type { AppointmentsRepository } from './appointments.repository';
import { CancellationService } from './cancellation.service';
import {
  AppointmentAlreadyCancelledError,
  AppointmentAlreadyStartedError,
  AppointmentNotFoundError,
} from './domain/errors';

/** Error choice only, with a fake repository; the atomic update and races are covered by test/appointments/appointment-cancellation.e2e.int-spec.ts. */
const NOW = new Date('2027-01-01T00:00:00Z');

const CONFIRMED: AppointmentView = {
  id: 'a1',
  dealershipId: 'd1',
  customerId: 'c1',
  vehicleId: 'v1',
  serviceTypeId: 's1',
  serviceBay: { id: 'b1', code: 'BAY-1', name: 'Bay 1' },
  technician: { id: 't1', code: 'TECH-1', name: 'Tech 1' },
  startTime: new Date('2027-01-04T09:00:00Z'),
  endTime: new Date('2027-01-04T10:00:00Z'),
  status: 'CONFIRMED',
  createdAt: new Date('2026-12-30T00:00:00Z'),
  cancelledAt: null,
  timeZone: 'Europe/London',
};
const CANCELLED: AppointmentView = { ...CONFIRMED, status: 'CANCELLED', cancelledAt: NOW };

function fakeRepository() {
  return {
    cancelAppointment: jest.fn().mockResolvedValue(true),
    findAppointment: jest.fn().mockResolvedValue(CANCELLED),
  };
}

describe('CancellationService', () => {
  let repo: ReturnType<typeof fakeRepository>;
  let service: CancellationService;
  let cancelled: jest.Mock;

  beforeEach(() => {
    repo = fakeRepository();
    // A stub, not `new Metrics()`: each real instance starts default-metrics timers that live as long as the process.
    cancelled = jest.fn();
    service = new CancellationService(
      repo as unknown as AppointmentsRepository,
      new FixedClock(NOW),
      { appointmentCancelled: cancelled } as unknown as Metrics,
    );
  });

  it('AC-20 cancels with now from the Clock and returns the re-read appointment', async () => {
    await expect(service.cancel('a1')).resolves.toBe(CANCELLED);
    expect(repo.cancelAppointment).toHaveBeenCalledWith('a1', NOW);
    expect(repo.findAppointment).toHaveBeenCalledWith('a1');
  });

  it('AC-24 a successful cancel increments appointments_cancelled_total once', async () => {
    await service.cancel('a1');

    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  describe('no row updated → the re-read chooses the error (AC-21)', () => {
    beforeEach(() => {
      repo.cancelAppointment.mockResolvedValue(false);
    });

    afterEach(() => {
      // AC-24: a rejected cancel (404 / 409 / 422) is not counted.
      expect(cancelled).not.toHaveBeenCalled();
    });

    it('AC-21 unknown id → APPOINTMENT_NOT_FOUND', async () => {
      repo.findAppointment.mockResolvedValue(null);

      await expect(service.cancel('a1')).rejects.toBeInstanceOf(AppointmentNotFoundError);
    });

    it('AC-21 already cancelled → APPOINTMENT_ALREADY_CANCELLED', async () => {
      repo.findAppointment.mockResolvedValue(CANCELLED);

      await expect(service.cancel('a1')).rejects.toBeInstanceOf(AppointmentAlreadyCancelledError);
    });

    it('AC-21 cancelled and started → APPOINTMENT_ALREADY_CANCELLED (the state is final)', async () => {
      repo.findAppointment.mockResolvedValue({
        ...CANCELLED,
        startTime: new Date('2026-12-31T09:00:00Z'),
      });

      await expect(service.cancel('a1')).rejects.toBeInstanceOf(AppointmentAlreadyCancelledError);
    });

    it('AC-21 still CONFIRMED (start ≤ now) → APPOINTMENT_ALREADY_STARTED', async () => {
      repo.findAppointment.mockResolvedValue({ ...CONFIRMED, startTime: NOW });

      await expect(service.cancel('a1')).rejects.toBeInstanceOf(AppointmentAlreadyStartedError);
    });
  });
});
