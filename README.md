# Slate (working name)

Booking and scheduling for salons and barbershops in Ghana. **Phase 5, hardening:** online booking,
the shop day, deposits, text reminders and the owner's view, then load, accessibility, speed and restore
checks ([results, including what is still open](docs/phase5-results.md)). A test-mode Paystack deposit
and refund have worked, and a real text has arrived.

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

## Deposits and texts

The owner saves a Paystack **test** key or a MoMo number at `/money`, and sets a deposit per service.
`/owner` shows takings, deposits held and refunds to make.

| Setting | For |
|---|---|
| `ARKESEL_API_KEY`, `SMS_SENDER` | Real texts. Without both, development writes them to `.pg/sms.log` |
| `PAYMENT_EMAIL_DOMAIN` | A domain you own, for the placeholder email Paystack requires |
| `ALLOW_LIVE_KEYS=yes` | Accept live Paystack keys. Leave unset until launch |

Set these in your own terminal. Never commit them.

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

A rehearsal of restoring the database into a new server:

```bash
pnpm restore:check
```

Speed on a slowed phone. Start the built app, then measure it from a second terminal:

```bash
API_URL=http://127.0.0.1:5211 pnpm build && node scripts/e2e-server.ts
```

```bash
pnpm measure
```

Putting it online: [docs/deploy-azure.md](docs/deploy-azure.md). The hosted database settings are
rehearsed on this machine with:

```bash
pnpm hosted:check
```

Showing it to a shop, with a month of made-up bookings (`pnpm showcase`): [docs/demo.md](docs/demo.md).
