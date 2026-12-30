# 9. Online booking and shop setup

Date: 30 December 2026. Status: proposed (Phase 2).

## Decision

- A shop's page is `/s/<address>` and exists only once the owner publishes it. A visitor gives a web
  address, not a business id, so one extra row-level rule lets the app find that one published shop.
- The server works out price, length and free times. The browser only says what was picked.
- The private link's secret is 256 random bits made in the customer's browser, placed after `#` so it
  never reaches a server log. Only its hash is stored, as the booking's request id, so a repeated
  request cannot book twice.
- Each booking keeps its price, items and steps as booked. Moving it keeps that shape.
- A customer's typed name is kept on the booking. The name already saved for their phone number is
  never shown to them, so knowing someone's number reveals nothing.
- Moving is open until the shop's notice period; cancelling until the start. Nothing is charged, so
  there is nothing to forfeit.
- Photos are shrunk in the browser (which drops location data) and checked by their first bytes.
  They live in a folder behind `packages/adapters` until hosting brings object storage.

## Limits, and what is missing before real customers

- **Fake bookings.** A phone number is not verified. There are limits (3 bookings ahead per number,
  30 open holds and 60 new holds a minute per shop), but a determined script can still fill a diary
  or use up the holds. A bot check, and codes or deposits by SMS (Phase 4), close this. The per-minute
  limit is held in memory, so it resets on restart.
- **No messages.** The customer is told to keep their link. If they lose it, only the shop can help,
  and the shop has no screen to cancel or move yet (Phase 3).
- Not built: deposits, per-person prices or times, reviews, several branches, days off and one-off
  hours in setup (the tables and engine support them), an e-mail address field.
- Stored photos are not deleted when replaced.
