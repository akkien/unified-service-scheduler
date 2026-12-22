/** Which resource a concurrent booking took, for logs and the retry metric (FR-3, ADR-0003 implementation note). */
export type ConflictResource = 'vehicle' | 'bay' | 'technician' | 'unknown';

/** What the attempt after an exclusion violation sees, compared with the choice that was rejected. */
export interface ConflictEvidence {
  readonly previous: { readonly bayId: string; readonly technicianId: string };
  readonly vehicleBooked: boolean;
  /** Lowest-`code` free bay now, `undefined` when none is free. */
  readonly firstFreeBayId: string | undefined;
  /** Lowest-`code` free qualified technician now, `undefined` when none is free. */
  readonly firstFreeTechnicianId: string | undefined;
}

/**
 * Derives the conflicting resource from the re-selection, never from the database message (ADR-0002 note).
 * Candidates are ordered by `code`, so a resource that is still free is still first; the result can only be wrong if a
 * lower-`code` resource was freed at the same moment — that affects logs only, never the booking.
 */
export function deriveConflictResource(evidence: ConflictEvidence): ConflictResource {
  if (evidence.vehicleBooked) return 'vehicle';
  if (evidence.firstFreeBayId !== evidence.previous.bayId) return 'bay';
  if (evidence.firstFreeTechnicianId !== evidence.previous.technicianId) return 'technician';
  return 'unknown';
}
