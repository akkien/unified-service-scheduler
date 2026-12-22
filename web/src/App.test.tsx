import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const D = '10000000-0000-4000-8000-000000000001';
const S = '20000000-0000-4000-8000-000000000001';
const C = '30000000-0000-4000-8000-000000000001';
const V = '40000000-0000-4000-8000-000000000001';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const APPOINTMENT = {
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  status: 'CONFIRMED',
  serviceBay: { id: 'b1', code: 'BAY-01', name: 'Bay 1' },
  technician: { id: 't1', code: 'TECH-01', name: 'Alex Morgan' },
  startTime: '2027-01-11T09:00:00.000Z',
  endTime: '2027-01-11T10:00:00.000Z',
  timeZone: 'Europe/London',
};

type Answer = Response | (() => Promise<Response>);
const answer = (value: Answer) => (value instanceof Response ? Promise.resolve(value) : value());

/** The API as the page sees it; `booking` answers the POST, `availability` (optional) the slot list. */
function mockApi(booking: Answer, availability?: Answer) {
  return vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (init?.method === 'POST') return answer(booking);
    if (availability !== undefined && url.includes('/availability')) return answer(availability);
    if (url.endsWith('/dealerships'))
      return Promise.resolve(
        json(200, { data: [{ id: D, name: 'Northside Motors', timeZone: 'Europe/London' }] }),
      );
    if (url.endsWith('/service-types'))
      return Promise.resolve(
        json(200, { data: [{ id: S, code: 'OIL', name: 'Oil service', durationMinutes: 60 }] }),
      );
    if (url.endsWith('/customers'))
      return Promise.resolve(
        json(200, {
          data: [
            {
              id: C,
              name: 'Ada Lovelace',
              vehicles: [{ id: V, vin: 'VIN1', make: 'VW', model: 'Golf' }],
            },
          ],
        }),
      );
    if (url.includes('/availability'))
      return Promise.resolve(
        json(200, {
          data: [{ startTime: APPOINTMENT.startTime, endTime: APPOINTMENT.endTime }],
          date: '2027-01-11',
          timeZone: 'Europe/London',
        }),
      );
    return Promise.reject(new Error(`unexpected ${url}`));
  });
}

const choose = (name: RegExp, value: string) => {
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
};

/** Fills the form like a user: dealership, service, customer, vehicle, date, then the 09:00 slot. */
async function fillForm() {
  render(<App />);
  await screen.findByRole('heading', { name: /book a service appointment/i });
  choose(/^dealership/i, D);
  choose(/^service type/i, S);
  choose(/^customer/i, C);
  choose(/^vehicle/i, V);
  fireEvent.change(screen.getByLabelText(/^date/i), { target: { value: '2027-01-11' } });
  await screen.findByRole('option', { name: '09:00' });
  choose(/^start time/i, APPOINTMENT.startTime);
}

describe('demo booking page (AC-27)', () => {
  let fetchMock: ReturnType<typeof mockApi>;

  beforeEach(() => {
    fetchMock = mockApi(json(201, APPOINTMENT));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('AC-27 shows the confirmed appointment after a successful booking', async () => {
    await fillForm();

    fireEvent.click(screen.getByRole('button', { name: 'Book' }));

    const panel = await screen.findByRole('status');
    expect(within(panel).getByText(/BAY-01/)).toBeTruthy();
    expect(within(panel).getByText(/TECH-01/)).toBeTruthy();
    expect(within(panel).getByText(APPOINTMENT.id)).toBeTruthy();
    expect(panel.textContent).toContain('09:00');
    expect(panel.textContent).toContain('Europe/London');
    // The slot list is read again after the booking.
    const availabilityCalls = () =>
      fetchMock.mock.calls.filter(([input]) => (input as string).includes('/availability')).length;
    await vi.waitFor(() => {
      expect(availabilityCalls()).toBe(2);
    });
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post?.[1]?.body as string)).toEqual({
      dealershipId: D,
      serviceTypeId: S,
      customerId: C,
      vehicleId: V,
      startTime: APPOINTMENT.startTime,
    });
  });

  it('AC-27 shows the error code and detail of a problem response', async () => {
    fetchMock = mockApi(
      json(409, {
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'NO_BAY_AVAILABLE',
        detail: 'No service bay is free for the whole service duration.',
        requestId: 'r1',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await fillForm();

    fireEvent.click(screen.getByRole('button', { name: 'Book' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('409 NO_BAY_AVAILABLE');
    expect(alert.textContent).toContain('No service bay is free for the whole service duration.');
  });

  it('AC-27 lists the field errors of a 400 from a manually entered start time', async () => {
    fetchMock = mockApi(
      json(400, {
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        code: 'VALIDATION_ERROR',
        detail: 'The request is invalid.',
        requestId: 'r2',
        errors: [
          {
            field: 'startTime',
            messages: ['startTime must be an ISO-8601 date-time with an offset'],
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByRole('heading', { name: /book a service appointment/i });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.change(screen.getByRole('textbox', { name: /start time/i }), {
      target: { value: 'tomorrow 9am' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Book' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('400 VALIDATION_ERROR');
    expect(alert.textContent).toContain(
      'startTime: startTime must be an ISO-8601 date-time with an offset',
    );
  });

  it('AC-27 an unreachable API during booking shows a network error and removes the previous result', async () => {
    let posts = 0;
    fetchMock = mockApi(() => {
      posts += 1;
      return posts === 1
        ? Promise.resolve(json(201, APPOINTMENT))
        : Promise.reject(new TypeError('Failed to fetch'));
    });
    vi.stubGlobal('fetch', fetchMock);
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Book' }));
    await screen.findByRole('status');
    choose(/^start time/i, APPOINTMENT.startTime);

    fireEvent.click(screen.getByRole('button', { name: 'Book' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('NETWORK_ERROR');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('AC-27 a non-JSON error response (e.g. a proxy 502 page) shows its HTTP status', async () => {
    fetchMock = mockApi(() =>
      Promise.resolve(
        new Response('<html>Bad gateway</html>', {
          status: 502,
          statusText: 'Bad Gateway',
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    await fillForm();

    fireEvent.click(screen.getByRole('button', { name: 'Book' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('502');
    expect(alert.textContent).toContain('Bad Gateway');
  });

  it('AC-27 an availability error is shown under the slot list instead of "No free slot"', async () => {
    fetchMock = mockApi(
      json(201, APPOINTMENT),
      json(422, {
        type: 'about:blank',
        title: 'Unprocessable Content',
        status: 422,
        code: 'SERVICE_NOT_SUPPORTED_AT_DEALERSHIP',
        detail: 'No technician at this dealership is qualified for this service.',
        requestId: 'r3',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    await screen.findByRole('heading', { name: /book a service appointment/i });
    choose(/^dealership/i, D);
    choose(/^service type/i, S);
    fireEvent.change(screen.getByLabelText(/^date/i), { target: { value: '2027-01-11' } });

    expect((await screen.findByText(/SERVICE_NOT_SUPPORTED_AT_DEALERSHIP/)).textContent).toContain(
      'No technician',
    );
  });

  it('AC-27 changing the date clears the slots of the previous choice', async () => {
    await fillForm();

    fireEvent.change(screen.getByLabelText(/^date/i), { target: { value: '' } });

    expect(screen.queryByRole('option', { name: '09:00' })).toBeNull();
  });
});
