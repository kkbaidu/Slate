# 10. The shop day: diary, walk-ins and queue

Date: 30 December 2026. Status: proposed (Phase 3).

## Decision

- The diary uses EventCalendar (decision 3). Moves and stretches are checked on the server, keep the
  chair if it is free and take another if not. Overlapping on purpose ("squeeze in") is offered only
  to owners, managers and the front desk, and is recorded.
- The queue's estimate uses the same engine as online booking: first come, first served, around the
  bookings already made, with chairs and hours respected. It is worked out when read, not stored.
- Starting someone early moves their booking to now if that is free. Finishing early gives the rest
  of the time back.
- Staff with their own column can mark their own clients arrived, started and finished. They cannot
  cancel, move or see the queue or the client list. **The owner should confirm this.**
- Customers join the queue only when the shop turns it on. They see their own place and nothing about
  anyone else. The board is a signed-in screen and shows first names only.
- Client notes are encrypted (AES-256-GCM), bound to the client, and never written to the activity log.
- Offline is reading only: the built app caches its own files, and the diary keeps the next seven days,
  with names and phone numbers, on the device. Signing out removes them.

## Limits, and what is missing before real customers

- **Fake queue joins.** Phone numbers are not verified. One place per number, 30 waiting and 20 joins a
  minute limit the damage; a script could still fill the queue. Anyone with the address can join from
  home while it is on.
- **No messages**, so nobody is told they are nearly up. The customer must keep the page open (Phase 4).
- A tablet left signed in shows client details, and keeps them offline.
- Offline changes (queued walk-ins and arrivals, section 11 of the plan) are not built.
- Not built: client photos and consent, days off and breaks in setup, payment at finishing, the owner's view.
- Not tried on a physical tablet or Android device, or with a screen reader.
