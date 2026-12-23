import { routeLabel, UNMATCHED_ROUTE } from './http-metrics.middleware';

describe('routeLabel (AC-24)', () => {
  it('AC-24 a matched route gives its template, not the raw path', () => {
    expect(routeLabel({ baseUrl: '', route: { path: '/api/v1/appointments/:id' } })).toBe(
      '/api/v1/appointments/:id',
    );
  });

  it('AC-24 a route matched inside a mounted router joins the mount path and the route path', () => {
    expect(routeLabel({ baseUrl: '/api/v1', route: { path: '/appointments' } })).toBe(
      '/api/v1/appointments',
    );
  });

  it.each([
    ['no route (404 handler, body parser error)', { baseUrl: '' }],
    ['a route without a string path', { baseUrl: '', route: { path: /regex/ } }],
  ])('AC-24 %s gives the bounded label unmatched', (_, req) => {
    expect(routeLabel(req)).toBe(UNMATCHED_ROUTE);
  });
});
