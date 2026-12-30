# Spec: tides-last-second

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. Every month row's `validUntil` in `tideRows` is the next local midnight minus 1 ms, i.e. the last millisecond before the next local midnight, inclusive.
  2. `resolveTideDay` answers available for every instant from a row's `validFrom` through its `validUntil` inclusive, and the next local midnight belongs to the next month's row.
  3. For January 2027 in `America/Belem`:
     - `2027-02-01T02:59:59.500Z` (23:59:59.500 on 31 January) is available, local date `2027-01-31`, answered by January's series.
     - `2027-02-01T02:59:59.001Z` and `2027-02-01T02:59:59.999Z` are the same.
     - `2027-02-01T03:00:00.000Z` is available, local date `2027-02-01`, answered by February's series.
  4. For every month of 2027, the last 999 ms of the month (23:59:59.001–23:59:59.999 local) are available, carry that month's last local date, and are answered by that month's series.
  5. December 2027 has no next table: `2028-01-01T00:00:00-03:00` remains unavailable with reason `stale`.
  6. `TideRow.validUntil` documentation says it is the last millisecond before the next local midnight, inclusive.
- **Design:**
  - In `tools/launch/tide-table.ts`, change `validUntil: validFrom + days.length * DAY_MS - 1000` to `validUntil: validFrom + days.length * DAY_MS - 1`.
  - Update the comment on `TideRow.validUntil` from "Inclusive at second precision, as the database column." to state that it is now the last millisecond before the next local midnight, inclusive.
  - No change to `apps/api/src/tides.ts`, the API coverage rule, the database schema, or any stored data.
- **i18n:** None. No user-facing copy changes.
- **Flags:** None.
