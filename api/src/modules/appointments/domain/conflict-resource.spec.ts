import { deriveConflictResource, type ConflictEvidence } from './conflict-resource';

const previous = { bayId: 'bay-1', technicianId: 'tech-1' };
const unchanged: ConflictEvidence = {
  previous,
  vehicleBooked: false,
  firstFreeBayId: 'bay-1',
  firstFreeTechnicianId: 'tech-1',
};

describe('deriveConflictResource', () => {
  it.each<[string, Partial<ConflictEvidence>, string]>([
    ['the vehicle is booked now', { vehicleBooked: true }, 'vehicle'],
    [
      'the vehicle wins over a changed bay',
      { vehicleBooked: true, firstFreeBayId: 'bay-2' },
      'vehicle',
    ],
    ['the previous bay is no longer the first free one', { firstFreeBayId: 'bay-2' }, 'bay'],
    ['no bay is free any more', { firstFreeBayId: undefined }, 'bay'],
    [
      'the previous technician is no longer the first free one',
      { firstFreeTechnicianId: 'tech-2' },
      'technician',
    ],
    [
      'no qualified technician is free any more',
      { firstFreeTechnicianId: undefined },
      'technician',
    ],
    ['nothing changed', {}, 'unknown'],
  ])('FR-3 derives the conflicting resource when %s', (_name, change, expected) => {
    expect(deriveConflictResource({ ...unchanged, ...change })).toBe(expected);
  });
});
