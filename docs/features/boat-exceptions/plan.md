# Proof and implementation

1. Reproduce #193 in apps/api/test/boat-route-detail.test.ts.
2. In apps/api/src/boat-schedules.ts reuse the projection in apps/api/src/boats.ts:411–433. Compare only dates with exceptions to bound extra work. Preserve genuine changes.
3. Run the route tests, workspace checks, parity and Worker smoke.
