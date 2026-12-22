import { recordBookingAttempt, runWithBookingAttempts } from './booking-attempts';

describe('booking attempts context (AC-28)', () => {
  it('AC-28 counts the attempts recorded inside the request, across awaits', async () => {
    const attempts = await runWithBookingAttempts(async (read) => {
      recordBookingAttempt();
      await Promise.resolve();
      recordBookingAttempt();
      return read();
    });

    expect(attempts).toBe(2);
  });

  it('AC-28 is 0 when nothing was recorded', async () => {
    await expect(runWithBookingAttempts(async (read) => Promise.resolve(read()))).resolves.toBe(0);
  });

  it('AC-28 recording outside a booking request is a no-op', () => {
    expect(() => {
      recordBookingAttempt();
    }).not.toThrow();
  });
});
