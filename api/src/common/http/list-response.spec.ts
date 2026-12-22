import { toListResponse } from './list-response';

describe('toListResponse', () => {
  it('FR-8 wraps items in a { data } envelope', () => {
    expect(toListResponse([1, 2])).toEqual({ data: [1, 2] });
  });

  it('FR-8 wraps an empty list as { data: [] }', () => {
    expect(toListResponse([])).toEqual({ data: [] });
  });
});
