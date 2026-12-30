# 7. Web app and design system

Date: 30 December 2026. Status: proposed (Phase 1).

## Decision

- Next.js 16 for the screens, Hono for the API, as separate processes.
- `packages/ui` holds the colours and components taken from the approved mock-ups. A test checks that
  text colours meet WCAG AA in all three shop colours, light and dark.
- Components are hand-written with plain CSS classes. Tailwind is used for page layout only.
- **Change from the plan:** no shadcn/ui or Radix yet. The one overlay is the browser's own modal
  dialog. Add Radix when a component needs what the platform does not give (menus, comboboxes).
- Fonts are served by the app. The component page's photos are placeholders loaded from Unsplash and
  must not reach a real shop's page.

## Reviews

The design skill named in the plan guided the work. The later review passes it lists
(`emil-design-eng`, `impeccable`, `web-design-guidelines`) have not been run.
