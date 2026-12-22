import { AppointmentQueryService } from './appointment-query.service';
import type { AppointmentCriteria, AppointmentsRepository } from './appointments.repository';
import type { AppointmentView } from './appointment-view';
import { AppointmentNotFoundError, DealershipNotFoundError } from './domain/errors';

/** Service logic only, with a fake repository; queries and HTTP are covered by test/appointments/appointment-queries.e2e.int-spec.ts. */
const VIEW: AppointmentView = {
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
  createdAt: new Date('2027-01-01T00:00:00Z'),
  cancelledAt: null,
  timeZone: 'Europe/London',
};

const CRITERIA: AppointmentCriteria = {
  dealershipId: 'd1',
  from: new Date('2027-01-04T00:00:00Z'),
  to: new Date('2027-01-05T00:00:00Z'),
  technicianId: 't1',
};

function fakeRepository() {
  return {
    findAppointment: jest.fn().mockResolvedValue(VIEW),
    dealershipExists: jest.fn().mockResolvedValue(true),
    listAppointments: jest.fn().mockResolvedValue([VIEW]),
  };
}

describe('AppointmentQueryService', () => {
  let repo: ReturnType<typeof fakeRepository>;
  let service: AppointmentQueryService;

  beforeEach(() => {
    repo = fakeRepository();
    service = new AppointmentQueryService(repo as unknown as AppointmentsRepository);
  });

  it('AC-18 returns the appointment with the given id', async () => {
    await expect(service.get('a1')).resolves.toBe(VIEW);
    expect(repo.findAppointment).toHaveBeenCalledWith('a1');
  });

  it('AC-18 unknown id → APPOINTMENT_NOT_FOUND', async () => {
    repo.findAppointment.mockResolvedValue(null);

    await expect(service.get('missing')).rejects.toBeInstanceOf(AppointmentNotFoundError);
  });

  it('AC-19 passes the criteria to the repository and returns its rows', async () => {
    await expect(service.list(CRITERIA)).resolves.toEqual([VIEW]);
    expect(repo.listAppointments).toHaveBeenCalledWith(CRITERIA);
  });

  it('AC-19 unknown dealership → DEALERSHIP_NOT_FOUND, not an empty list', async () => {
    repo.dealershipExists.mockResolvedValue(false);
    repo.listAppointments.mockResolvedValue([]);

    await expect(service.list(CRITERIA)).rejects.toBeInstanceOf(DealershipNotFoundError);
  });
});
