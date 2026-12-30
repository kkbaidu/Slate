# 4. Toolchain and the local database

Date: 30 December 2026. Status: proposed (Phase 0 spike).

- pnpm workspaces, Node 24 running TypeScript directly, TypeScript 7.1.2 (no problems so far),
  Vitest 5.1.2, fast-check 5.0.1.
- Playwright stays at 1.58.2 because its browser was already on this Mac.
- Tests and demos start their own PostgreSQL 17 in `.pg/`, reached only through a socket in that
  folder: no network port and no password. It is for development only. Set `PG_BIN` if PostgreSQL
  is not Homebrew's.
- The diary spike is in `spikes/`, to be replaced by `apps/web`, not grown into it.
