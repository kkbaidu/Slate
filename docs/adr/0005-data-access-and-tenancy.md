# 5. How the app reaches the database, and how shops are kept apart

Date: 30 December 2026. Status: proposed (Phase 1).

## Decision

- Drizzle describes the tables (`packages/db/src/schema.ts`). What it cannot express is hand-written
  SQL in `migrations/0001_security.sql`: the no-overlap constraint, row-level security and grants.
- The app logs in as `slate_app` and sign-in as `slate_auth`. Neither owns a table or can skip
  row-level security. Migrations run as the admin.
- Each request runs in a transaction that names one business (`asBusiness`). With none named, every
  tenant table reads as empty.
- Composite foreign keys `(x_id, business_id)` stop one shop's row pointing at another's.
- `booking_event` and `audit_event` can be added to and read, not changed or deleted by the app.
- A new table with a `business_id` needs its own policy and grant in its migration. A test reads the
  database catalogue and fails if one is missing.
- **Change from the plan:** our own `membership` table, not Better Auth's organisation plugin, so
  there is one source of truth for who belongs to which shop. One shop per account for now.

## Not built yet

Payment and message tables (Phase 4), the `adapters` package and the pg-boss worker. Nothing needs
them yet. The API does not take bookings yet; `packages/db/src/bookings.ts` is tested on its own.
