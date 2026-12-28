# Verification and changes

1. Reproduce missing storage, API projection, local midnight, partial information and tab behavior in the launch, route detail and widget tests. Keep regression cases for missing fields and invalid amounts.
2. Extend packages/contracts, the launch sample and content SQL. Append one nullable JSON column in packages/db. Use ADD COLUMN to preserve the old projection and avoid rebuilding D1 tables.
3. Validate optional details on read in apps/api/src/boats.ts. Reuse the local date from boat-schedules.ts and routes/v1/boats.ts. Reject expired quotes for future departures too.
4. Render in packages/widgets/transport and apps/app/src/components/next-boats.tsx. Check six catalogs, phone layout and keyboard interaction. Update launch and design documentation.
5. Run the workspace, migration, parity and browser checks. Exercise old reads on the new schema locally without contacting production.
