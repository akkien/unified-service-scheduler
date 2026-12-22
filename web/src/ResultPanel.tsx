import type { Appointment, ProblemError } from './api';
import { formatLocal } from './time';

export type Result =
  { kind: 'booked'; appointment: Appointment } | { kind: 'problem'; problem: ProblemError };

/** The confirmed appointment, or the problem `code` / `detail` / `errors[]` of a rejected booking (spec AC-27, FR-9). */
export function ResultPanel({ result }: { result: Result }) {
  if (result.kind === 'problem') {
    const { problem } = result;
    return (
      <section role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900">
        <p className="font-mono text-sm font-semibold">
          {problem.status > 0 ? `${String(problem.status)} ` : ''}
          {problem.code}
        </p>
        <p className="mt-1">{problem.detail}</p>
        {problem.errors.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-sm">
            {problem.errors.map((error) => (
              <li key={error.field}>
                <span className="font-mono">{error.field}</span>: {error.messages.join('; ')}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  const { appointment } = result;
  return (
    <section
      role="status"
      className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-900"
    >
      <p className="font-semibold">Booked — {appointment.status}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt>Bay</dt>
        <dd>
          {appointment.serviceBay.code} · {appointment.serviceBay.name}
        </dd>
        <dt>Technician</dt>
        <dd>
          {appointment.technician.code} · {appointment.technician.name}
        </dd>
        <dt>Start</dt>
        <dd>
          {formatLocal(appointment.startTime, appointment.timeZone)} ({appointment.timeZone})
        </dd>
        <dt>End</dt>
        <dd>{formatLocal(appointment.endTime, appointment.timeZone)}</dd>
        <dt>UTC</dt>
        <dd className="font-mono">
          {appointment.startTime} → {appointment.endTime}
        </dd>
        <dt>Id</dt>
        <dd className="font-mono">{appointment.id}</dd>
      </dl>
    </section>
  );
}
