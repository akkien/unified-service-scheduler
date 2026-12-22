/** Typed calls to the booking API (spec FR-1, FR-8, FR-9, FR-11). The page only displays what the API returns. */

const API_URL: string =
  (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';

export interface Dealership {
  id: string;
  name: string;
  timeZone: string;
}
export interface ServiceType {
  id: string;
  code: string;
  name: string;
  durationMinutes: number;
}
export interface Vehicle {
  id: string;
  vin: string;
  make: string;
  model: string;
}
export interface Customer {
  id: string;
  name: string;
  vehicles: Vehicle[];
}
export interface Slot {
  startTime: string;
  endTime: string;
}
export interface AssignedResource {
  id: string;
  code: string;
  name: string;
}
export interface Appointment {
  id: string;
  status: 'CONFIRMED' | 'CANCELLED';
  serviceBay: AssignedResource;
  technician: AssignedResource;
  startTime: string;
  endTime: string;
  timeZone: string;
}
export interface BookingRequest {
  dealershipId: string;
  serviceTypeId: string;
  customerId: string;
  vehicleId: string;
  startTime: string;
}

/** An RFC 9457 problem+json body (FR-9): the page shows `code`, `detail` and `errors[]`. */
export class ProblemError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: string,
    readonly errors: { field: string; messages: string[] }[] = [],
  ) {
    super(`${String(status)} ${code}`);
  }
}

/** Status 0: the request never got an HTTP answer (API down, CORS rejection, network). */
export function networkError(): ProblemError {
  return new ProblemError(0, 'NETWORK_ERROR', `Could not reach the API at ${API_URL}.`);
}

/** Any failure as a ProblemError, so the page always has something to show (AC-27). */
export function toProblem(error: unknown): ProblemError {
  return error instanceof ProblemError ? error : networkError();
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api/v1${path}`, init);
  } catch {
    throw networkError();
  }
  // Only JSON bodies are parsed: a proxy error page (HTML 502) or an empty body must not become a SyntaxError.
  const isJson = response.headers.get('Content-Type')?.includes('json') ?? false;
  const body: unknown = isJson ? await response.json().catch(() => undefined) : undefined;
  if (!response.ok) {
    const problem = (body ?? {}) as Partial<{
      code: string;
      detail: string;
      errors: ProblemError['errors'];
    }>;
    throw new ProblemError(
      response.status,
      problem.code ?? 'UNEXPECTED_RESPONSE',
      problem.detail ?? (response.statusText || `HTTP ${String(response.status)}`),
      problem.errors,
    );
  }
  if (body === undefined) {
    throw new ProblemError(
      response.status,
      'UNEXPECTED_RESPONSE',
      'The API answered without a JSON body.',
    );
  }
  return body as T;
}

const list = async <T>(path: string): Promise<T[]> => (await call<{ data: T[] }>(path)).data;

export const api = {
  dealerships: () => list<Dealership>('/dealerships'),
  serviceTypes: () => list<ServiceType>('/service-types'),
  customers: () => list<Customer>('/customers'),
  availability: (dealershipId: string, serviceTypeId: string, date: string) =>
    list<Slot>(
      `/availability?${new URLSearchParams({ dealershipId, serviceTypeId, date }).toString()}`,
    ),
  book: (booking: BookingRequest) =>
    call<Appointment>('/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(booking),
    }),
};
