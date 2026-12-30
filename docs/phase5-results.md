# Phase 5: hardening results

Run on 30 December 2026, on one Mac. Nothing is hosted, so no figure here comes from a real phone, a real network in Ghana or a production server.

## Checks

| Check | Result |
|---|---|
| Unit, database and API tests | 254 passed |
| Browser tests, including accessibility | 22 passed |
| Diary tests | 12 passed |
| Restore rehearsal (`pnpm restore:check`) | 5 of 5 |
| Type check | passed |

## What failed, and is fixed

| Found | Effect | Fix |
|---|---|---|
| Six people booking six different barbers for one instant: 1 got through, 5 were told "taken" | A busy moment turned customers away while barbers and chairs were free | The API looks again for a free chair when two requests reach for the same one |
| A flood of hold requests kept counting even when refused | A shop's online booking stayed shut for as long as the flood lasted | Refused requests no longer count (same for the queue) |
| No size limit on request bodies for sign-in and staff pages | Anyone could send very large requests to the sign-in address | 64KB limit everywhere except photo upload, which has its own |
| pnpm 12.3.4 had a critical advisory (writes outside its store) | Risk on the developer's machine and in CI | Updated to 12.31.0 |
| Day buttons and diary cards were named differently from what they show | Voice control could not press them | Names now begin with the visible words |
| A heading level was skipped on empty screens | Harder to move about with a screen reader | Fixed |
| The booking page jumped as times loaded (layout shift 0.315) | A tap could land on the wrong thing | Space is kept for the times (now 0.000) |

The 30-hold limit is now also counted under a lock. The test did not manage to pass it before the change.

## Speed

`pnpm measure`: built app, network slowed to 1.6Mbps with 150ms delay, processor 4 times slower, median of 3 first visits.

| Page | Main content | Tap response | Layout shift | Downloaded |
|---|---|---|---|---|
| Shop | 2.5s (target 2.5s) | 40ms | 0.005 | 419KB |
| Booking | 0.5s | 48ms | 0.000 | 327KB |
| Queue | 1.4s | not measured | 0.001 | 230KB |

- The shop page only just meets the target. Its sample cover photo comes from another company's server.
- Available times: 500 requests, 20 at a time, about 150 a second, 95% under 220ms, none failed.
- Diary with 10 people and 150 bookings: drawn in 0.4s; dragging held 17 to 18ms a frame. This used a mouse on this Mac, not a finger on the pilot tablet.

## Backup

A sample shop was dumped and restored into a new PostgreSQL server: all 31 tables identical, security rules and grants intact, a private note opened with the saved key, a double booking still refused.

A real backup also needs, kept apart from the database:

- the notes key (without it, client notes and saved Paystack keys are lost)
- the sign-in secret
- the uploaded photos

Point-in-time recovery comes with hosting and has not been tried. On a hosted server the backup login must be allowed to read past row security, or the dump will fail.

## Still open

In order of importance, before real customers:

1. **Phone numbers are not checked.** Since these results, a shop takes at most 20 new online bookings an hour and 60 a day, so a script can no longer fill the diary in minutes. It can still book 60 false times in a day, and using up the limit stops real customers booking online until it passes. A code by text, a bot check (such as Cloudflare Turnstile) or deposits would close this.
2. **Sign-in limits are shared by everyone.** With no trusted proxy, one stranger's wrong guesses can block all sign-ins for a short while. Name the proxy's address header when hosting is chosen.
3. **No limit on reading** (shop page, times) or on asking Paystack about one's own payment. A per-address limit belongs at the host.
4. Scripts are not restricted by the content security policy, and HTTPS-only is not set; both belong with hosting.
5. When two staff book the same chair at the same instant, one is told it is busy and has to press again.
6. A development-only tool (esbuild, inside drizzle-kit) has a moderate advisory. The part with the flaw is not used.
7. The calendar library's own markup fails two accessibility rules (grid roles, and a button role on its cards). Cards can still be opened and moved by keyboard.

## Not done

- No screen reader was tried by a person.
- No booking timed with five first-time customers, and no new shop timed to publish.
- The `web-design-guidelines` and `impeccable` reviews were not run.
- Paystack and SMS had not run against real accounts when these checks were made. Both have since: see [decision record 11](adr/0011-money-and-messages.md).
