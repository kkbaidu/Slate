# Slate (working name)

Booking and scheduling for salons and barbershops in Ghana. **Phase 3, the shop day:** online booking
from Phase 2, plus the diary, walk-ins, the queue, check-in, client notes, and reading the diary
offline. There are no payments or messages yet.

- Plan: [docs/01-booking-planning-and-architecture.md](docs/01-booking-planning-and-architecture.md)
- Approved mock-ups: [docs/mockups/](docs/mockups/)
- Decisions: [docs/adr/](docs/adr/)

## Needs

Node 24, pnpm and PostgreSQL 17 (Homebrew's `postgresql@17`).

```bash
pnpm install
```

## Run it

```bash
pnpm dev
```

Then open http://localhost:5200. The component page is at `/components`. The database is a throwaway
server in `.pg/`, reachable only from this machine.

To sign in, make your own shop (you type your password; owners then set up an authenticator app):

```bash
pnpm owner:create
```

Or add a made-up, already published shop with an owner, a front desk and a barber. Its logins go to
`.pg/sample-logins.txt`:

```bash
pnpm sample
```

Signed in as an owner or manager, choose **Set up your shop**, then publish it. Customers book at
`/s/<your page address>`.

Staff screens: `/diary` (day and week), `/board` (the queue, for a screen in the shop) and `/clients`.
When the desk turns joining on, customers join the queue at `/s/<your page address>/queue`.

The diary opens without a connection only in the built app, not under `pnpm dev`. Client notes are
encrypted with `.pg/notes-key` in development and `NOTES_KEY` elsewhere. Losing the key loses the notes.

## Demos

The diary, in your browser. Drag a booking; pull its lower edge to lengthen it. On touch, hold
first. "Full day test" loads 10 people and 150 bookings.

```bash
pnpm demo
```

100 people taking the same time at once, then an expired hold and a squeeze-in:

```bash
pnpm demo:booking
```

To try the diary on a real tablet on your own Wi-Fi, run this and open the "Network" address it
prints. It makes the sample page visible to others on that network while it runs.

```bash
pnpm demo --host
```

## Tests

```bash
pnpm test
```

The app in a phone-sized browser, built as it would ship:

```bash
pnpm test:web
```

The diary spike:

```bash
pnpm test:diary
```

```bash
pnpm typecheck
```
