# 3. Keep EventCalendar for the diary

Date: 30 December 2026. Status: proposed (Phase 0 spike).

## Decision

Use `@event-calendar/core` 5.24.4 (MIT, no paid tier found in its README, licence or changelog).
Do not build the day view ourselves.

## What it did

- A column per person with photos, colour by service, a now line, drag between columns, resize.
- On touch: hold to pick up, then drag; a swipe scrolls. After a hold the booking stays selected
  with a handle. Tried with scripted touches in Chromium and by hand-scripted gestures in Safari on
  an iPad Pro 11-inch simulator.
- 10 people and 150 bookings in Chromium with the CPU slowed four times: page ready in about
  0.6 to 1.5 s across runs; frames while dragging 16 ms median, 20 to 37 ms at the 95th
  percentile, and a worst frame of about 110 to 120 ms.

## Where it falls short, and what the spike did

| Gap | Fix in the spike |
|---|---|
| Hold delay is 1 second by default | Set to 350 ms |
| No keyboard move or resize documented | Added Alt + arrows (with Shift to stretch) |
| No swipe between people on a phone | Added, about 30 lines |
| Resize handle is small for a finger | CSS |
| Blue tap highlight and library selection colour | CSS |
| Now line has no time label | CSS plus a variable updated by us |
| Does not know our rules (skills, hours, processing gaps) | Checked on drop with `packages/domain` |

## Against building it

The mock-up's hand-built day view shows we could draw it. Building it would also mean writing
auto-scroll while dragging, touch scroll against drag, resize, overlap layout and sticky headers,
and then testing all of that on real devices. The gaps above are small beside that. Revisit if a
real tablet shows drag problems we cannot fix from outside, or if a needed change means forking.

## Not proven

- No physical tablet or Android device. No screen reader.
- Frame timings are from a fast Mac slowed in software, not from a cheap tablet.
- The full-day speed and refusal cases ran in Chromium only.
- Version 6 is in beta. Stay on 5.x and read its notes before moving.
