import type { AppointmentView, BookedAppointment } from '../appointment-view';
import { toAppointmentResponse } from './appointment.response';

const BOOKED: BookedAppointment = {
  id: 'a1',
  dealershipId: 'd1',
  customerId: 'c1',
  vehicleId: 'v1',
  serviceTypeId: 's1',
  serviceBay: { id: 'b1', code: 'BAY-1', name: 'Bay 1' },
  technician: { id: 't1', code: 'TECH-1', name: 'Tech 1' },
  startTime: new Date('2027-01-11T09:00:00Z'),
  endTime: new Date('2027-01-11T10:00:00Z'),
  status: 'CONFIRMED',
  createdAt: new Date('2027-01-01T12:34:56.789Z'),
  cancelledAt: null,
  timeZone: 'Europe/London',
};

describe('toAppointmentResponse', () => {
  it('FR-1 maps a booking to the response body with UTC Z instants and the dealership time zone (ADR-0007)', () => {
    expect(toAppointmentResponse(BOOKED)).toEqual({
      id: 'a1',
      status: 'CONFIRMED',
      dealershipId: 'd1',
      customerId: 'c1',
      vehicleId: 'v1',
      serviceTypeId: 's1',
      serviceBay: { id: 'b1', code: 'BAY-1', name: 'Bay 1' },
      technician: { id: 't1', code: 'TECH-1', name: 'Tech 1' },
      startTime: '2027-01-11T09:00:00.000Z',
      endTime: '2027-01-11T10:00:00.000Z',
      timeZone: 'Europe/London',
      createdAt: '2027-01-01T12:34:56.789Z',
      cancelledAt: null,
    });
  });

  it('AC-18 maps a cancelled appointment with status CANCELLED and cancelledAt in UTC Z', () => {
    const cancelled: AppointmentView = {
      ...BOOKED,
      status: 'CANCELLED',
      cancelledAt: new Date('2027-01-02T08:15:00Z'),
    };

    expect(toAppointmentResponse(cancelled)).toMatchObject({
      status: 'CANCELLED',
      cancelledAt: '2027-01-02T08:15:00.000Z',
    });
  });
});
