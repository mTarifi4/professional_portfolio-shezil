# Shezil – T1D Companion

A desktop web demo of a companion app for people living with type 1 diabetes:
glucose, meal, insulin, and mood logging; a CBT thought-record journal with
grounding exercises; a scripted check-in companion; and reminders delivered as
browser notifications.

Logs and journal entries stay in the browser. The server stores only what
reminders need: a browser push subscription, the reminder titles and times,
and the browser's timezone.

> This is a demo, not a medical device. It never calculates or recommends
> insulin doses; the "testing simulator" shows illustrative arithmetic only.

## Quick start

Requires Node.js 24 and pnpm 10 (`corepack enable`, or `npm install -g pnpm`).

```sh
pnpm install
pnpm dev
```

Open http://localhost:5173. `pnpm dev` starts everything: a local PostgreSQL in
`.dev/` (no system install needed), the API server on port 8080, and the Vite
dev server, which forwards `/api` to the API. Web Push keys are generated on
first run. Stop it all with Ctrl+C.

To use your own database or keys, copy `.env.example` to `.env`.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Run the app locally with hot reload |
| `pnpm preview` | Run a production build locally (offline support works here) |
| `pnpm test` | API unit and integration tests (starts a throwaway PostgreSQL) |
| `pnpm test:e2e` | Browser tests against a production build with a throwaway database |
| `pnpm typecheck` | Typecheck every package |
| `pnpm --filter @workspace/db run push` | Apply schema changes to `DATABASE_URL`, confirming any data loss |
| `pnpm --filter @workspace/api-spec run codegen` | Regenerate the API client and Zod schemas from `lib/api-spec/openapi.yaml` |

Before the first `pnpm test:e2e`, install the test browser with
`pnpm --filter @workspace/e2e exec playwright install chromium`. The Web Push
tests are opt-in because they need Google Chrome and internet access to
Google's push service: `E2E_PUSH=1 pnpm test:e2e`.

## How reminders work

1. In **Settings → Reminders**, the browser asks for notification permission,
   subscribes to Web Push, and registers with the API using a random device
   token kept in `localStorage` (the server stores only its hash).
2. Whenever reminders change in the **Planner**, the browser syncs the full
   list. Logging a meal adds a one-time post-meal re-check two hours later.
3. The API checks every 15 seconds for due reminders and sends each one once.
   A reminder missed by up to 10 minutes (for example, during a restart) is
   still sent; later than that it is skipped rather than arriving stale.

Notifications arrive while the browser is running, even with Shezil closed.
Supported browsers: current desktop Chrome, Edge, and Firefox.

## Project layout

| Path | Contents |
| --- | --- |
| `artifacts/shezil` | React + Vite web app, service worker in `public/sw.js` |
| `artifacts/api-server` | Express API and the reminder scheduler |
| `lib/db` | Drizzle schema (`src/schema`) and local PostgreSQL helpers |
| `lib/api-spec` | OpenAPI spec: the source of truth for the API contract |
| `lib/api-zod`, `lib/api-client-react` | Code generated from the spec; do not edit |
| `scripts` | The `pnpm dev` / `pnpm preview` runner |
| `e2e` | Playwright browser tests |
