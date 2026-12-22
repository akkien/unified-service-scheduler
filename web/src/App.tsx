import { type SyntheticEvent, useEffect, useState } from 'react';
import {
  api,
  type Customer,
  type Dealership,
  type ProblemError,
  type ServiceType,
  type Slot,
  toProblem,
} from './api';
import { type Result, ResultPanel } from './ResultPanel';
import { localTime } from './time';

const field =
  'mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-sky-500 focus:outline-none';
const label = 'block text-sm font-medium text-slate-700';

interface References {
  dealerships: Dealership[];
  serviceTypes: ServiceType[];
  customers: Customer[];
}

/**
 * The demo booking page (spec AC-27, ADR-0004): one form, one result panel. Start times come from the availability endpoint (FR-11), so the
 * page does no time-zone maths; "enter manually" sends any ISO-8601 string to demo validation and rule errors.
 */
export function App() {
  const [refs, setRefs] = useState<References>();
  const [loadError, setLoadError] = useState<string>();
  const [dealershipId, setDealershipId] = useState('');
  const [serviceTypeId, setServiceTypeId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [availabilityError, setAvailabilityError] = useState<ProblemError>();
  const [startTime, setStartTime] = useState('');
  const [manual, setManual] = useState(false);
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  /** Bumped after a booking so the slot list is read again (the booked slot may no longer be free). */
  const [bookings, setBookings] = useState(0);

  useEffect(() => {
    Promise.all([api.dealerships(), api.serviceTypes(), api.customers()])
      .then(([dealerships, serviceTypes, customers]) => {
        setRefs({ dealerships, serviceTypes, customers });
      })
      .catch(() => {
        setLoadError('Could not load reference data — is the API running?');
      });
  }, []);

  useEffect(() => {
    if (manual || dealershipId === '' || serviceTypeId === '' || date === '') return;
    let current = true;
    api
      .availability(dealershipId, serviceTypeId, date)
      .then((found) => {
        if (current) setSlots(found);
      })
      .catch((error: unknown) => {
        if (current) setAvailabilityError(toProblem(error));
      });
    return () => {
      current = false;
    };
  }, [manual, dealershipId, serviceTypeId, date, bookings]);

  const dealership = refs?.dealerships.find((d) => d.id === dealershipId);
  const vehicles = refs?.customers.find((c) => c.id === customerId)?.vehicles ?? [];

  /** A new choice invalidates the slots read for the previous one (and their error). */
  function resetSlots() {
    setStartTime('');
    setSlots([]);
    setAvailabilityError(undefined);
  }

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setResult(undefined);
    setBusy(true);
    try {
      const appointment = await api.book({
        dealershipId,
        serviceTypeId,
        customerId,
        vehicleId,
        startTime,
      });
      setResult({ kind: 'booked', appointment });
      setBookings((count) => count + 1);
      setStartTime('');
    } catch (error) {
      setResult({ kind: 'problem', problem: toProblem(error) });
    } finally {
      setBusy(false);
    }
  }

  if (loadError !== undefined) return <p className="p-8 text-red-700">{loadError}</p>;
  if (refs === undefined) return <p className="p-8 text-slate-500">Loading…</p>;

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold text-slate-900">Book a service appointment</h1>
      <form
        onSubmit={(event) => void submit(event)}
        className="space-y-4 rounded-lg bg-white p-6 shadow"
      >
        <label className={label}>
          Dealership
          <select
            className={field}
            value={dealershipId}
            onChange={(e) => {
              setDealershipId(e.target.value);
              resetSlots();
            }}
          >
            <option value="">Choose…</option>
            {refs.dealerships.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Service type
          <select
            className={field}
            value={serviceTypeId}
            onChange={(e) => {
              setServiceTypeId(e.target.value);
              resetSlots();
            }}
          >
            <option value="">Choose…</option>
            {refs.serviceTypes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.durationMinutes} min)
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label className={label}>
            Customer
            <select
              className={field}
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setVehicleId('');
              }}
            >
              <option value="">Choose…</option>
              {refs.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Vehicle
            <select
              className={field}
              value={vehicleId}
              onChange={(e) => {
                setVehicleId(e.target.value);
              }}
            >
              <option value="">Choose…</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.make} {v.model} · {v.vin}
                </option>
              ))}
            </select>
          </label>
        </div>
        {manual ? (
          <label className={label}>
            Start time (ISO-8601 with offset)
            <input
              className={field}
              value={startTime}
              placeholder="2027-01-11T09:00:00+00:00"
              onChange={(e) => {
                setStartTime(e.target.value);
              }}
            />
          </label>
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <label className={label}>
              Date{dealership === undefined ? '' : ` (${dealership.timeZone})`}
              <input
                type="date"
                className={field}
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  resetSlots();
                }}
              />
            </label>
            <label className={label}>
              Start time
              <select
                className={field}
                value={startTime}
                onChange={(e) => {
                  setStartTime(e.target.value);
                }}
              >
                <option value="">
                  {availabilityError !== undefined
                    ? 'Unavailable'
                    : slots.length === 0
                      ? 'No free slot'
                      : 'Choose…'}
                </option>
                {dealership !== undefined &&
                  slots.map((s) => (
                    <option key={s.startTime} value={s.startTime}>
                      {localTime(s.startTime, dealership.timeZone)}
                    </option>
                  ))}
              </select>
              {availabilityError !== undefined && (
                <span className="mt-1 block text-xs text-red-700">
                  {availabilityError.code}: {availabilityError.detail}
                </span>
              )}
            </label>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={manual}
            onChange={(e) => {
              setManual(e.target.checked);
              resetSlots();
            }}
          />
          Enter the start time manually (to try invalid or rejected times)
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
        >
          {busy ? 'Booking…' : 'Book'}
        </button>
      </form>
      {result !== undefined && <ResultPanel result={result} />}
    </main>
  );
}
