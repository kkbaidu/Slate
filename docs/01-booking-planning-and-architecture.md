# Booking and scheduling: plan and architecture

For a Claude Code agent and for the owner, Kingsley Korankye Baidu. Read all of it before writing code.
Written 29 December 2026. Working name: **Slate** (a placeholder, not checked for trademarks or domains).

**The aim:** booking that customers enjoy using and businesses trust all day, on a core that never double-books.

## Contents

1. Product decision
2. What people get
3. Scope by release
4. Design direction
5. Architecture
6. Data model
7. The scheduling engine
8. Booking rules and states
9. Payments and deposits
10. Messages
11. Weak and lost internet
12. Security, privacy and abuse
13. Ghana rules to check
14. Stack
15. Setup, skills and tools
16. Build plan
17. Testing and done
18. Risks
19. Open questions
20. Sources

---

## 1. Product decision

**Recommended, awaiting the owner's yes:** appointment booking for **salons, barbershops, spas and nail and lash studios in Ghana**. Clinics, tutors and other services come later.

Why (a judgement to test, not a finding):
- One flow covers them all: pick a service, a person and a time.
- The work is visual, so a beautiful product is an advantage and there is something to photograph.
- A missed slot is lost income, so deposits and reminders have an obvious value.
- Clinics add health records and stricter rules. Events and hotels are different products.

**Booking alone will not set it apart.** Fresha lists Accra barbers, and local products already advertise online booking (Self Vibe, Salonzee, AyaBookings, Schedule247, Slotlyy). These are their own public pages; none was tested. We have to win on these:

| Edge | Meaning |
|---|---|
| Bookings and walk-ins in one diary | A barber with a queue at the door uses the same screen as one with appointments. We believe many shops are mostly walk-in: **confirm on visits** |
| Customers need no app and no account | A link or QR code, a name and a phone number |
| Mobile money deposits | Confirmed by the payment provider, not by a screenshot |
| No commission on the shop's own clients | A flat subscription. Marketplace products charge a fee on new clients they bring |
| Beautiful shop pages | Each business gets a page it is proud to share |
| Fast on a cheap phone and a weak network | Measured, see section 17 |

**Position:** your own booking page and diary, as polished as the big names, built for how shops here work.

**Before phase 2, visit at least five businesses.** Note how they book now, how many walk in, how often people fail to show, and whether they would ask for a deposit. Those notes outrank this document.

A public marketplace for finding salons is **not** in scope. It needs many businesses and marketing money first.

## 2. What people get

### Customer (phone first)
- A shop page: photos, services with price and duration, staff, opening hours, location, reviews from completed visits.
- Book in under a minute: service, person (or "anyone"), time, name and phone, deposit if asked.
- Times offered are real. A chosen time is held while they pay.
- Confirmation with a calendar file, directions and a private link to move or cancel.
- Reminders by SMS or WhatsApp.
- Walk-in queue: scan the QR at the door, join, see the estimated wait, get a message when nearly due.

### Business
| Need | What we build |
|---|---|
| See the day at a glance | Diary with one column per person, drag to move, stretch to lengthen |
| Walk-ins | Add in two taps; they sit beside bookings and in the queue |
| No-shows | Deposits, reminders, a client's history, a cancellation rule the customer sees before booking |
| Real services | Processing gaps (colour developing), clean-up time, chairs and rooms, add-ons, prices that differ by person |
| Staff | Working hours, breaks, leave, what each person can do, commission |
| Clients | Visit history, preferences, notes, photos with consent |
| Money | Deposit and balance per visit, daily takings, staff totals |
| The owner away from the shop | Phone view: today, takings, empty slots, no-shows, trends |
| Setting up | Guided, with sample services; a shareable page in under 15 minutes |

## 3. Scope by release

**Release 1 (pilot-ready)**
- Shop page and booking flow, move and cancel by link.
- Services, add-ons, durations, processing gaps, buffers.
- Staff hours, breaks, leave; chairs and rooms.
- Diary (day and week), walk-ins and queue, check-in, complete, no-show.
- Deposits by Paystack or a manually confirmed MoMo transfer.
- SMS confirmation and reminders; email if an address is given.
- Client records, staff roles, activity log, core reports.
- One business, one or more branches.

**Release 2:** WhatsApp messages, two-way Google Calendar sync, waitlist that fills cancellations, reviews, repeat appointments, packages and memberships, checkout through the Counter POS.

**Later:** clinics and classes, group bookings, marketplace, native apps.

**Not building:** holding customer money, payroll, medical records.

## 4. Design direction

**Approved by the owner on 30 December 2026: the look in `mockups/`. Build to match it** (serve that folder with a local web server and open `index.html`). Typeface pairing A (Bricolage Grotesque with Figtree) is the default: it was recommended, and the owner approved without naming another. Accent: tangerine on ink, with teal and berry as shop choices. The mock-up diary is hand-built; the diary spike in section 14 still applies.

**The look is the first requirement here.** The owner rejected a flat, rigid first design for the POS and approved a soft, visual second one (see `../pos-brief/mockups/`). Start from that taste, but give this product **its own identity**: a sister, not a copy.

### The seven qualities, made concrete
| Quality | Here it means |
|---|---|
| Strong visual hierarchy | One main action per screen. Time, person and price read first |
| Excellent typography | A warm, characterful display face with a very readable text face. Show three pairings as mock-ups. Tabular figures for times and money |
| Responsive layouts | Customer pages designed for a 360px phone first. Diary designed for tablet and desktop, with its own phone layout (one person at a time, swipe between) |
| Thoughtful animation | Motion explains: the chosen service travels into the summary, times ripple in, the confirmation assembles like a ticket |
| Good interactions | Instant response to every touch, undo instead of "are you sure", no dead ends |
| Professional branding | A name, logo, colour system and voice. Each shop sets its accent colour and cover photo, checked for contrast |
| Excellent mobile experience | Thumb-reach actions, bottom sheets, 44px targets, no horizontal scroll |

### Signature screens (mock these first)
1. Shop page: large photography, services that are pleasant to browse.
2. Time picker: a friendly day strip and grouped times (morning, afternoon, evening), with the next free time offered first.
3. Confirmation: a ticket worth screenshotting.
4. Diary: colour by service, staff photos on columns, a live "now" line.
5. Queue board for a screen in the shop.
6. Owner's phone view with rich charts.

### Rules
- Soft surfaces, generous corners and spacing, photos with good placeholders. Light and dark.
- GSAP for motion (including Flip for shared-element moves). ApexCharts for charts. Phosphor icons.
- React Bits for the marketing site's showpieces. Not inside the diary or booking flow.
- Respect reduced motion. Every animation can be interrupted and must finish even when frames are throttled. Motion never delays a tap.
- Empty, loading, full-day, error and offline states are designed. "No times today" always offers the next free day.
- Plain English, kept in one place so local languages can be added.
- Never invent reviews, ratings, client counts or "only 2 slots left". Sample content is labelled as sample.
- Photos: free-licence stock for mock-ups, with each credit recorded. Never a real person's photo as a fake staff member or reviewer on a live page.

**Mock-ups first.** The owner approves before any screen is built for real.

## 5. Architecture

```
  Customer's phone ─┐
                    ├─► Web app (Next.js): shop pages, booking, staff dashboard
  Shop tablet/phone ┘                 │
                                      ▼
                     API (Hono) ── scheduling engine (pure package)
                          │                 │
                          ▼                 ▼
                     PostgreSQL (row-level security, no-overlap constraints)
                          │
                     Job worker (pg-boss): reminders, hold expiry, reports
                          │
        Adapters: payments (Paystack) · SMS · WhatsApp · email · calendar · file storage
```

**Principles**
1. **The database makes double booking impossible**, not the screen.
2. **The server decides availability and price.** It never trusts the browser.
3. **The scheduling engine is pure code**: same inputs, same answer, no clock or database inside.
4. **Every write and webhook is safe to repeat.**
5. **Outside services sit behind adapters**, each with a fake for tests.
6. A modular monolith. No microservices.

```
slate/
  apps/web/          Next.js: public pages, booking, dashboard, marketing
  apps/api/          Hono API, webhooks, job worker
  packages/domain/   availability, pricing, booking rules, money. No I/O
  packages/db/       Drizzle schema, migrations, security rules, seed
  packages/ui/       design tokens and components
  packages/adapters/ payments, messages, calendar, storage
  docs/              this document, decisions (ADRs), visit notes
```

It is a **separate repository** from the POS (`~/Documents/counter`). Reuse ideas and copy small, tested pieces (money in pesewas, payment adapter, tenancy tests). Do not link the two repositories.

## 6. Data model

Every tenant table has `business_id`. Instants are `timestamptz`; each branch has an IANA time zone. Money is integer pesewas.

| Group | Tables |
|---|---|
| Organisation | business, branch, user, membership (role), page_theme |
| Offer | service, service_step, add_on, staff_service (price and duration overrides), resource (chair, room) |
| Availability | working_hours (weekly, local time), exception (one day), time_off |
| Booking | booking, booking_item (copies name, price, duration), allocation (who or what is busy, and when), hold, queue_entry, booking_event |
| People | client, client_note, client_photo, consent |
| Money | payment, refund, deposit_policy |
| Messages | message (channel, template, status, cost), preference |
| Audit | audit_event |

`allocation` is the heart. Each row says one person or resource is busy for one time range:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE allocation (
  id          uuid PRIMARY KEY,
  business_id uuid NOT NULL,
  booking_id  uuid NOT NULL,
  subject_id  uuid NOT NULL,          -- a staff member or a resource
  during      tstzrange NOT NULL,     -- half open: [start, end)
  active      boolean NOT NULL DEFAULT true,   -- false once released or cancelled
  override    boolean NOT NULL DEFAULT false,  -- staff squeezed this in on purpose
  EXCLUDE USING gist (subject_id WITH =, during WITH &&) WHERE (active AND NOT override)
);
```

Two requests for the same slot: one commits, the other gets an error the API turns into "that time was just taken", with the nearest free times. Half-open ranges let 10:00 to 11:00 sit beside 11:00 to 12:00. Retry once if PostgreSQL reports a deadlock.

## 7. The scheduling engine

**Input:** service steps and buffers, each candidate person's hours, exceptions, leave and busy ranges, required resources, lead time, how far ahead booking is open, slot step, the current time.
**Output:** the start times that work, and for whom.

- A service is a list of steps: **busy** (needs the person), **processing** (frees the person, may keep the chair), **clean-up**. A barber can cut hair while another client's colour develops.
- "Anyone" assigns the free person with the fewest booked minutes that day. Owners can change the rule.
- Offer times that avoid leaving unsellable gaps; never hide all other times.
- Working hours are local wall-clock times. Use Temporal (with `temporal-polyfill` where needed). Ghana is UTC+0 with no clock changes, but do not assume that: test with a zone that has them.
- Property tests: no offered time ever overlaps, leaves working hours or ignores a resource.
- Cache nothing until measured. When caching, the database constraint stays the final word.

Build the engine ourselves. Cal.com's commercial edition closed its source in April 2026, and its open fork, Cal.diy, is described for personal, non-production use and reported to lack team scheduling.

## 8. Booking rules and states

```
held ─► awaiting_deposit ─► confirmed ─► arrived ─► in_service ─► completed
  └─► expired                  ├─► cancelled
                               └─► no_show
```

- A hold lasts 10 minutes (setting). A database constraint cannot test the current time, so the transaction that takes a slot first releases any expired hold that overlaps it; a job also sweeps.
- **Money arrives after the hold expired:** try to take the same slot again; if it is gone, tell the customer, offer other times or refund. Never drop the payment.
- Moving a booking is one transaction: the old time is freed only if the new one is taken.
- The price and cancellation rule the customer saw are copied onto the booking.
- Every change writes a `booking_event` with who and when.
- Staff may deliberately overlap (squeeze someone in). Store it with `override = true`, record who did it, and show it clearly. Online booking can never do this. The engine still counts it as busy, but the constraint does not, so both booking paths first take a transaction lock for that person and day.

## 9. Payments and deposits

- **Each business uses its own Paystack account.** Money goes to the shop, never through us.
- A booking is paid only when a signed webhook or a verify call says so.
- Many small shops will not have Paystack on day one. **Fallback:** show the shop's MoMo number and a reference; staff confirm receipt by hand, marked "confirmed by staff". The hold is longer and visible in the diary.
- Deposit policy per service: none, fixed or percentage; refundable until a set time.
- Paystack's local collection fee is reported as 1.95% by several third-party pages. Confirm on Paystack's own pricing page, and how fees behave on refunds.
- Provider secret keys stay on the server, encrypted. The owner enters them; the agent never does. Test mode in development.

## 10. Messages

| Moment | Release 1 |
|---|---|
| Booked, moved, cancelled | SMS, plus email if given |
| Day before and two hours before | SMS |
| Queue: nearly your turn | SMS |
| Staff: new or changed booking | In app and web push |

- One adapter for SMS (compare Arkesel and Hubtel). Their pages and comparisons quote roughly GH₵0.02 to 0.03 per SMS. A **sender ID needs approval** before launch, so apply early.
- WhatsApp (release 2) needs Meta business verification and approved templates, and is charged per message. Sources disagree on the Ghana rate: check Meta's rate card.
- Track what each message costs and include a fair bundle in the price.
- Keep texts to one segment. No marketing without recorded consent, with an easy stop. No messages at night.
- Retries never send twice.

## 11. Weak and lost internet

Online booking needs the server: it is the only place that can promise a time. The shop still has to work when the line drops.

- The dashboard is installable. It keeps the next seven days on the device and shows them offline, clearly marked with the time last updated.
- Walk-ins, arrivals and completions made offline are queued and sent in order, with IDs made on the device.
- A queued item the server refuses (a clash with an online booking) goes to a "needs attention" list. It is never silently lost.
- No second sync engine in release 1. If shops need full offline editing, look at PowerSync, which passed the POS offline test.
- Customer pages: server rendered, light, usable before animations load.

## 12. Security, privacy and abuse

- Roles: owner, manager, front desk, staff. Staff see their own diary and only what they need about clients.
- Row-level security on every tenant table, with a test proving one business cannot read another.
- Owners: email, password and a second factor. Customers: no account; a long random private link (stored hashed) and a one-time code for sensitive changes.
- **Abuse to design for:** bots filling a diary with fake bookings, and bots triggering thousands of paid SMS. Rate limit by phone and address, add a bot check, require a code or deposit when a number looks risky, and cap daily message spend with an alert.
- Allergies and similar notes are sensitive: restrict, encrypt, and collect only when needed.
- Client photos need recorded consent and can be deleted. Ask for no more than a name and phone to book.
- Data Protection Act, 2012 (Act 843): register with the Data Protection Commission; let businesses export and delete client data. A replacement law was under review in 2026.
- Daily encrypted backups, with a restore rehearsed before the pilot.

## 13. Ghana rules to check

- The VAT registration threshold is reported **abolished for services** from 1 January 2026 (EY). Many of these businesses, and this software business, may have to register. **Ask an accountant.**
- Release 1 gives a **booking confirmation, not a tax invoice**, and must not look like one. Tax receipts and GRA E-VAT belong to the checkout in the POS (see the POS plan, section 4).
- None of this is legal advice.

## 14. Stack

Versions on npm on 29 December 2026. Check again at install and read the notes for new major versions.

| Part | Choice |
|---|---|
| Language | TypeScript 7.1.2 (drop to 6.x if tools break), pnpm workspaces, Node 24 |
| Web | Next.js 16.5.3, React 19.3.1, Tailwind 4.3.5, shadcn components restyled |
| Motion | GSAP 3.15.1 (its own "no charge" licence; read it) |
| Diary | EventCalendar (`@event-calendar/core` 5.24.4, MIT), which includes per-person columns. FullCalendar charges for that view |
| Charts | ApexCharts 8.10.2 |
| API | Hono 5.0.6, Zod 4 |
| Sign-in | Better Auth 1.7.32 (organisations, two-factor) |
| Database | PostgreSQL 17, Drizzle ORM 0.45.4, SQL migrations |
| Jobs | pg-boss 12 |
| Time and phone | temporal-polyfill, libphonenumber-js |
| Files | S3-compatible storage for photos; resize and compress on upload |
| Marketing | Sanity for text and help articles, Tally for demo requests, React Bits |
| Tests | Vitest, fast-check, Playwright (including phone sizes) |

- **ApexCharts licence:** free under US$2M for predefined charts in a hosted app. A paid OEM licence is needed if users can build or configure charts, so do not add a chart builder. Re-read before selling.
- **Diary spike:** prove touch dragging (long press defaults to about a second), styling to the approved design and speed with a full day. If it falls short, build the day view ourselves with a drag library.
- Booking data never goes into Sanity.
- **Hosting:** choose in phase 1: always-on API, worker and database with point-in-time recovery, measured from Accra. Vercel's free plan is for non-commercial use.

## 15. Setup, skills and tools

Already on this Mac: `taste-skill` 2.6.0, `web-design-guidelines`, `emil-design-eng`, `impeccable`, Node 24, pnpm, Docker, PostgreSQL 17 tools.

Create the project in `~/Documents/slate` as its own git repository and copy this document to `docs/`.

```bash
npx skills add supabase/agent-skills --skill supabase-postgres-best-practices -a claude-code
```

```bash
npx skills add better-auth/skills --skill '*' -a claude-code
```

```bash
npx skills add vercel-labs/agent-skills --skill vercel-react-best-practices --skill vercel-composition-patterns -a claude-code
```

```bash
npx skills add greensock/gsap-skills --skill '*' -a claude-code
```

```bash
claude mcp add --scope project playwright -- npx @playwright/mcp@latest
```

Read each skill before trusting it. If a name has changed, run `npx skills add <repo> --list`.

### Which guidance wins
1. This document.
2. Correctness (sections 6 to 13) over anything visual.
3. `taste-skill:design-taste-frontend` leads design; `taste-skill:taste-copywriting` for words.
4. `emil-design-eng` for interaction feel.
5. `impeccable` and `web-design-guidelines` as reviews after each screen.

### How the agent works
- Stop at the end of every phase with screenshots or a demo, and wait for approval.
- Tests first for availability, booking, money and permissions.
- A short decision record in `docs/adr/` for each real choice.
- Never enter passwords or live keys. No commit, push, deployment or message to a real phone without the owner's yes.

## 16. Build plan

| Phase | Work | Stop and show |
|---|---|---|
| 0. Look and risks | Mock-ups of the six signature screens; diary spike; no-overlap and availability spike | Clickable mock-ups; a test that fires many bookings at one slot and gets exactly one |
| 1. Foundation | Repository, database, security rules, sign-in, engine with tests, tokens and components, CI | Tests passing; component page |
| 2. Booking | Business setup, shop page, booking flow, move and cancel | Book from a phone end to end |
| 3. The shop day | Diary, walk-ins, queue, check-in, clients, offline reading | A full day run on a tablet |
| 4. Money and messages | Deposits, SMS, reminders, reports, owner view | Test-mode deposit and a real SMS to the owner |
| 5. Harden | Load and abuse tests, speed, accessibility, backup restore, security review | Results, including what failed |
| 6. Pilot | One business, beside its current method for two weeks | Daily log of problems and fixes |
| 7. Sell it | Marketing site, help pages, pricing | Live site |

No dates: they depend on the owner's hours and on finding a pilot.

## 17. Testing and done

- [ ] 100 simultaneous attempts on one slot give exactly one booking.
- [ ] Property tests find no offered time that breaks hours, leave, buffers or resources.
- [ ] Payment webhooks sent twice, late or out of order leave correct records.
- [ ] One business cannot read or change another's data.
- [ ] A first-time customer books in under 60 seconds on a phone (test with five people).
- [ ] Shop page: main content within 2.5s and response to taps within 200ms on a mid-range Android on slow 4G.
- [ ] Diary with 10 people and 150 bookings drags smoothly on the pilot tablet.
- [ ] Booking works by keyboard and screen reader; contrast meets WCAG AA in every shop colour.
- [ ] No horizontal scroll at 360px. Reduced motion works.
- [ ] A new business publishes its page within 15 minutes.
- [ ] A database restore has been rehearsed.
- [ ] `web-design-guidelines` and `impeccable` findings fixed or explained.

## 18. Risks

| Risk | What we do |
|---|---|
| Shops run on walk-ins and will not keep a diary | Make the queue first class; test on visits before phase 2 |
| Customers will not pay deposits | Deposits optional per service; measure in the pilot |
| Setting up Paystack puts shops off | Manual MoMo fallback |
| SMS cost eats the subscription | Cost per message tracked, bundle and cap |
| Established and local rivals | Win on walk-ins, MoMo, design and service; do not fight on a marketplace |
| Two products and one developer | Finish one phase of one product before starting the next phase of the other |

## 19. Open questions for the owner

1. Salons and barbers first, or another kind of business?
2. Do you know a business that would try it? Is it mostly walk-ins or appointments?
3. What name do you want?
4. Is this a product to sell, a portfolio piece, or both?
5. Do you have, or will you open, a Paystack test account and an SMS provider account?
6. How many hours a week can you give it beside the POS?

Defaults if unanswered: salons and barbers, the name "Slate", a portfolio piece built to sellable standard, test-mode payments only, no real messages.

## 20. Sources

Checked 29 December 2026. Prices and third-party claims can change and were not tested.

- [Self Vibe: beauty booking apps in Ghana](https://selfvibe.io/blog/best-beauty-booking-apps-in-ghana-in-2026-6-options-compared) (written by a competitor)
- [Fresha: barbers in Accra](https://www.fresha.com/lp/en/bt/barbershops/in/gh-accra) · [AyaBookings](https://ayabookings.com/post/why-every-salon-and-barbershop-in-ghana-needs-a-booking-system-in-2026-with-ayabookings) · [Salonzee](https://salonzee.com/) · [Schedule247](https://schedule247.app/) · [Slotlyy](https://slotlyy.com/)
- [Arkesel: sender IDs](https://arkesel.com/how-to-send-bulk-sms-with-your-sender-id/) · [Arkesel: Ghana SMS prices](https://arkesel.com/bulk-sms/ghana/)
- [YEN: WhatsApp charges from October 2026](https://yen.com.gh/business-economy/310749-whatsapp-charge-ghanaian-businesses-message-october-1/)
- [Cal.com v6.4 licence change](https://cal.com/blog/calcom-v6-4)
- [ApexCharts licence](https://github.com/apexcharts/apexcharts.js/blob/main/LICENSE.md) · [EventCalendar](https://github.com/vkurko/calendar)
- [Google: sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) (unverified apps are capped at 100 users)
- [EY: Ghana indirect tax changes](https://globaltaxnews.ey.com/news/2026-0163-ghanas-parliament-enacts-several-indirect-tax-related-laws-effective-1-january-2026)
