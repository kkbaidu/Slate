# 2. Our own pure availability engine

Date: 30 December 2026. Status: proposed (Phase 0 spike).

## Decision

`packages/domain` takes hours, exceptions, leave, busy ranges, chairs, the service's steps and the
current time, and returns start times with who can take each one. It reads no clock or database.
It is written here, as the plan says, not taken from Cal.com or Cal.diy.

Temporal comes from `temporal-polyfill`, because Node 24 does not have it.

## Choices the plan did not make

These are judgements. Change them if a shop works differently.

- The whole visit, buffers and processing time included, must fit inside one stretch of working
  time. So colour cannot develop across a lunch break.
- When the clocks change, a shift opens at the later reading of its start time and closes at the
  earlier reading of its end time. A time is never offered outside the hours on the clock, at the
  price of losing a little time on two nights a year. Ghana has no clock changes.
- Working hours cannot cross midnight. The engine refuses them.
- "Anyone" is ordered by fewest booked minutes that day, then by the order given.
- A time that leaves a gap too short to sell is marked (`strandedMinutes`), never hidden.
- A chair is chosen once per visit, not per step.

## How it is tested

Examples, clock-change cases for London, and properties with fast-check over four zones. The main
property compares the engine with a slower second implementation of the search, so it catches times
wrongly hidden as well as times wrongly offered.

fast-check 5 makes `assert` asynchronous. A property that is not awaited passes without checking
anything, so every one must be awaited.
