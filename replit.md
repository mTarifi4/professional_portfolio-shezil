# Shezil – T1D Companion

A desktop web demo of a companion for people living with type 1 diabetes: glucose/meal/mood logging, a CBT journal, and reminders delivered as browser notifications.

## Run & Operate

- `pnpm dev` — run everything locally (local PostgreSQL in `.dev/`, API on 8080, web on 5173)
- `pnpm preview` — same with a production web build (needed for offline/service-worker behaviour)
- `pnpm test` — API unit and integration tests; `pnpm test:e2e` — Playwright browser tests
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- API server env: `DATABASE_URL`, `PORT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (validated at startup in `artifacts/api-server/src/lib/env.ts`); see `.env.example`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Web: React 19, Vite 7, wouter; service worker for offline and push
- API: Express 5, `web-push`
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod, generated from the OpenAPI spec by Orval
- Tests: Vitest (API, against a throwaway `embedded-postgres`), Playwright (browser)
- Build: esbuild (API bundle), Vite (web)

## Where things live

- DB schema: `lib/db/src/schema` (`shezil_push_devices`, `shezil_reminders`)
- API contract: `lib/api-spec/openapi.yaml` (generated code in `lib/api-zod`, `lib/api-client-react`)
- Reminder timing: `artifacts/api-server/src/lib/schedule.ts`; persistence: `.../lib/store.ts`; delivery loop: `.../lib/reminder-scheduler.ts`
- Web app: `artifacts/shezil/src/App.tsx`; service worker: `artifacts/shezil/public/sw.js`
- Local dev runner: `scripts/src/dev.ts`

## Architecture decisions

- Logs and journal entries stay in browser `localStorage`; the server only holds what reminders need.
- Devices authenticate with a random token from `localStorage`; only its SHA-256 hash is stored.
- Each reminder occurrence is claimed with a single conditional `UPDATE` before sending, so it is delivered at most once even if passes overlap; failed sends release the claim to retry.
- Reminders up to 10 minutes late are still sent (catch-up window); later ones are skipped rather than delivered stale.
- Browser syncs replace the whole reminder list; delivery history survives unless a reminder's schedule changed.

## Product

- Dashboard with demo glucose stats and trend, quick logging, a scripted check-in companion, and an illustrative (non-dosing) calculation simulator
- Logbook with search, filter, CSV export, and print
- CBT thought records and grounding exercises
- Planner for daily and one-time reminders; logging a meal schedules a post-meal re-check
- Optional browser speech for voice logging

## User preferences

- Desktop web only for the MVP; no mobile/iOS-specific work.
- English only (Arabic/bilingual modes were removed for the MVP).
- Deployment is deferred; everything is verified locally first.

## Gotchas

- Keep VAPID keys stable: changing them breaks every existing browser subscription.
- `applySchema` in `lib/db/src/local.ts` runs the drizzle-kit CLI because drizzle-kit 0.31's programmatic `pushSchema` breaks on composite primary keys.
- `pnpm-workspace.yaml` overrides strip native binaries for unused platforms; linux-x64, macOS, and Windows x64 are kept.
- Production deployment must keep the API running continuously (the reminder scheduler runs in-process), and needs the VAPID variables set.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
