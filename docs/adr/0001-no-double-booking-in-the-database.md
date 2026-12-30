# 1. The database prevents double booking

Date: 30 December 2026. Status: proposed (Phase 0 spike).

## Decision

- `allocation` rows carry a PostgreSQL 17 exclusion constraint: one person or chair cannot have two
  active, non-override rows that overlap. Ranges are half open.
- Every writer also takes a transaction advisory lock for each person or chair and UTC day it
  touches, in sorted order. Only then does it release expired holds in the way and look for
  override rows, which the constraint ignores on purpose.
- A hold is a `booking` with status `held` and an expiry time. There is no separate `hold` table
  (a change from section 6 of the plan): `allocation.booking_id` needs a booking anyway, and one
  table means one place that can go wrong.
- A late payment takes the same time again if it is free, otherwise it gets `taken`.
- A move is one transaction. Old rows are deleted and recorded in `booking_event`.
- Online booking (`hold`) has no override argument. Staff override is a separate path and records
  who did it.
- A `request_id`, unique per business, makes a repeated request return the same booking.

## Found while testing

With the locks removed, 100 concurrent inserts for one slot still end with exactly one booking,
but PostgreSQL resolves them as a long chain of deadlocks. At the default `deadlock_timeout` of
one second this sometimes took more than 60 seconds. So the constraint is the guarantee, and the
locks are what keep it fast. Any new write path must take them.

## Left for Phase 1

- Drizzle. The spike is one SQL file and `pg`, which keeps the constraint visible. Phase 1 adds
  the Drizzle schema and a migration runner.
- Row-level security, users, services, money. Only composite foreign keys keep businesses apart here.
- The API must work out allocations itself from the service and the engine. It must never accept
  them from a browser.
- `confirm` does not check who is asking or whether money arrived. That is the payment adapter's job.
