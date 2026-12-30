# Slate (working name)

Booking and scheduling for salons and barbershops in Ghana. **Phase 1, the foundation:** database,
security rules, sign-in, booking engine, shared components and CI. There are no booking pages,
payments or messages yet.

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

Or add a made-up shop with an owner, a front desk and a barber. Their logins go to
`.pg/sample-logins.txt`:

```bash
pnpm sample
```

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
