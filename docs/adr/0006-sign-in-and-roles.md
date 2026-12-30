# 6. Sign-in and roles

Date: 30 December 2026. Status: proposed (Phase 1).

## Decision

- Better Auth with email, password (12 characters or more) and an authenticator app.
- Owners must have the authenticator app. Until then the API refuses them everything except setting
  it up. It is enforced on the server, not by the screens.
- No public sign-up. `pnpm owner:create` makes a shop and its owner in a terminal.
- Roles and permissions are one table in `packages/domain/src/permissions.ts`, checked in the API on
  every request. Row-level security keeps shops apart; it does not know about roles.
- Removing a membership ends access on the next request.
- The browser talks only to the web server, which forwards `/api`, so cookies are same-origin.

## Known gaps, to close before real shops use it

- The sign-in limit is shared by everyone, because no proxy address header is trusted yet. One person
  guessing can lock others out for a short while. Fix when hosting is chosen.
- No password reset, no staff invitations, no screen to manage the team. These need email or SMS.
- Whoever holds a new owner's password before the authenticator is set up can set up their own.
