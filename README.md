# Slate (working name)

Booking and scheduling for salons and barbershops in Ghana. **Phase 0 only:** two risk spikes.
There is no app, sign-in, payment or messaging yet.

- Plan: [docs/01-booking-planning-and-architecture.md](docs/01-booking-planning-and-architecture.md)
- Approved mock-ups: [docs/mockups/](docs/mockups/)
- Decisions: [docs/adr/](docs/adr/)

## Needs

Node 24, pnpm and PostgreSQL 17 (Homebrew's `postgresql@17`).

```bash
pnpm install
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

```bash
pnpm test:diary
```

```bash
pnpm typecheck
```
