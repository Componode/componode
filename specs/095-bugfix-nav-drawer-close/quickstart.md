# Quickstart: Validate drawer closes on navigation

**Feature**: `095-bugfix-nav-drawer-close`

## Prerequisites

- `pnpm install` at repo root.
- For the Playwright journey: the e2e stack per `playwright/README.md`
  (`pnpm e2e` boots it; `e2e:debug` retains it, `e2e:down` removes it).

## Validation scenarios

### 1. Unit — delegated close + same-route link

```bash
cd packages/frontend && pnpm test
```

Expected: the new drawer test renders the sidebar at `innerWidth < 768`,
opens the `Sheet` via the trigger, activates a nav link, and asserts the
`role="dialog"` is removed; a second assertion covers a link pointing at
the current route.

### 2. Journey — auto-close after navigation

```bash
cd playwright && pnpm e2e -- tests/journeys/app-shell.spec.ts
```

Expected: at 767×900 the journey opens the drawer with `Toggle Sidebar`,
clicks `Components`, the URL becomes `/components`, the `Sidebar` dialog
has count 0 **without** pressing Escape, focus is on the trigger, and the
`Components` heading is interactive/visible.

### 3. Manual smoke (optional)

`pnpm dev`, browser at 767px width (devtools device toolbar): open the
drawer, click `Components` — the drawer slides away and the list is
usable immediately; `Escape`, scrim click, `Ctrl+B`, and resizing past
768px still dismiss as before.
