# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository overview

A multi-tenant hospital EMR (Electronic Medical Records) system for a Nigerian hospital, covering outpatient/inpatient care, pharmacy, billing/HMO insurance claims, labour & delivery (partograph-based), ANC (antenatal care), radiology, laboratory, and staff/payroll administration.

npm workspaces monorepo:
- `packages/emr-backend` — Express + TypeScript + Prisma (PostgreSQL) REST API, plus a raw `ws` WebSocket server for realtime push (queue updates, notifications, labour alerts).
- `packages/emr-web` — Next.js 15 (App Router) + React 19 frontend. Role-based dashboards under `src/app/(dashboard)/<role>/...`.
- `packages/emr-extension` — Chrome MV3 extension that reads claim data out of the EMR web UI and autofills HMO insurance portals (Reliance, Hygeia, NHIS).
- `packages/shared` (`@emr/shared`) — enums, WebSocket event types, and DTO interfaces shared by backend and web. Built to `dist/` via `tsc`; both other packages import the compiled output (`@emr/shared` → `dist/index.js`/`dist/index.d.ts`), so **it must be rebuilt after changing `packages/shared/src/index.ts`** or consumers will see stale types.

## Commands

Run from the repo root unless noted.

```bash
npm run dev              # concurrently runs backend (port 4001) + web (port 3000)
npm run dev:backend      # ts-node-dev --respawn on packages/emr-backend/src/index.ts
npm run dev:web          # next dev --port 3000

npm run build            # builds all workspaces (shared must build before backend/web consume it)
npm run lint             # runs `lint` in every workspace (only emr-web defines one, via `eslint . --ext .ts,.tsx`)
```

Backend-specific (run with `--workspace=packages/emr-backend` from root, or `cd packages/emr-backend`):

```bash
npm run prisma:generate  # regenerate Prisma client after schema.prisma changes
npm run prisma:migrate   # create + apply a dev migration
npm run prisma:studio    # open Prisma Studio
npm run seed             # ts-node prisma/seed.ts
npm run clear:test-data  # ts-node scripts/clear-test-data.ts
npm run import:drugs     # ts-node scripts/import-drugs.ts — bulk drug catalog import
```

There is no automated test suite (no Jest/Vitest config, no `test` script). The various `test_*.ts`/`test-*.ts` files at the backend package root (`test_admin.ts`, `test_api.ts`, `test_db*.js`, etc.) are ad-hoc manual scripts run individually with `ts-node`/`node`, not a test harness — don't treat them as CI-checked coverage.

Single backend file execution: `npx ts-node packages/emr-backend/src/scripts/seedDrugs.ts` (or any script path).

## Architecture

### Backend (`packages/emr-backend`)

- **Entry point** `src/index.ts` wires up Express, a `ws` `WebSocketServer` on `/ws`, and mounts ~35 route modules under `/api/*` (one router per domain, e.g. `/api/patients`, `/api/labour`, `/api/hmo`). Also starts several cron-style background jobs at boot: `startStockAlertCron`, `startDraftCleanupCron`, `startAppointmentRemindersCron`, `startGmailListener`, `startVolusonDicomServer`.
- **Controllers** (`src/controllers/*Controller.ts`) each export an Express `Router` and contain routes + handlers directly — there is no separate service/repository layer for most domains; Prisma is called straight from route handlers via the singleton `src/lib/prisma.ts`.
- **Auth**: JWT access + refresh tokens (`src/middleware/authMiddleware.ts`). `authenticate` populates `req.user` (id, role, email, name, `canApproveFinance`, `isHeadOfCadre`) from the access token. `authorize(...roles)` is a per-route role gate; `authorizeFinanceApprover` additionally allows anyone with `canApproveFinance` or role PROPRIETOR/ADMIN. Almost every controller applies `router.use(authenticate)` then per-route `authorize(...)`.
- **Realtime**: `src/lib/wsManager.ts` is a singleton that tracks authenticated sockets (client sends an `AUTH` message with `userId`/`role` post-connect) and exposes `broadcast(type, payload, targetRoles?)` and `sendToUser(userId, type, payload)`. Controllers call these directly after mutating state to push live updates (e.g. queue changes, labour alerts, stock alerts) — check `@emr/shared`'s `NotificationType` enum for event types.
- **Errors**: `src/middleware/errorHandler.ts` is the last-mounted middleware; it special-cases Prisma error codes `P2002` (unique constraint → 409) and `P2025` (not found → 404), otherwise uses `err.status`/`AppError`. Throw `AppError(message, status)` from handlers rather than crafting raw `res.status().json()` for error paths where feasible.
- **Domain breadth**: the Prisma schema (`prisma/schema.prisma`, ~1900 lines, 60+ models) is the source of truth for the data model — covers patients/visits/encounters, pharmacy & stock (`DrugItem`, `StoreStock`, `ShopStock`, `Dispense`), billing (`Invoice`, `Payment`, `InsuranceClaim`, `DedicatedAccount`, `MoniepointTransaction`), inpatient/ward management, ANC (`AncBooking` + 5 related detail tables), labour & delivery (`LabourRecord`, `LabourObservation`, `LabourDeliveryOutcome`, `LabourAlertLog` — partograph-driven, see `src/utils/labourAlertEngine.ts`), HR (`DutyRoster`, `Payroll`, `Expense`), and medico-legal documents (`MedicalReport`, `BirthCertificate`, `DeathCertificate`).
- **Integrations** live under `src/services/`: `driveService`/`gmailListener` (Google APIs), `whatsappService`, `moniepointService` (POS payments), `emailService`, `volusonDicomService` (DICOM listener for ultrasound machine integration, started on port 11112).

### Web (`packages/emr-web`)

- Next.js App Router. All authenticated screens live under the `(dashboard)` route group, further split by role directory: `admin/`, `doctor/`, `nurse/`, `pharmacy/`, `cashier/`, `accountant/`, `proprietor/`, `laboratory/`, `radiology/`, `reception/`, `inpatient/`, `labour/`, `staff/`, `consent/`, `approvals/`.
- `src/app/(dashboard)/layout.tsx` is the auth gate for every dashboard route: it calls `fetchMe()` from `useAuthStore` on mount, redirects to `/login` if unauthenticated, enforces a 7-minute inactivity timeout (`useInactivityTimeout`), and contains hardcoded per-role path redirects (e.g. NURSE hitting `/doctor/patients` bounces to `/nurse`) — when adding a role-restricted page, check/extend this redirect logic rather than only gating in the page itself.
- **Auth state**: `src/store/authStore.ts` (Zustand + `persist`) holds the current user and drives `login`/`logout`/`fetchMe`. Access/refresh JWTs are stored in cookies (`emr_access_token`, `emr_refresh_token`) via `js-cookie`, not in the store.
- **API client**: `src/lib/api.ts` is a single Axios instance (`api`) with `baseURL = <API_URL>/api`. Request interceptor attaches the bearer token from cookies; response interceptor auto-refreshes on 401 (queues concurrent requests during refresh) and hard-redirects to `/login` on refresh failure. Prefer importing `api` from here over creating new axios instances. `WS_URL` is also exported from this file for WebSocket connections (see `src/hooks/useWebSocket.ts`).
- Domain-specific API wrappers live under `src/lib/api/*.ts` (e.g. `labour.ts`, `consents.ts`) — check there before adding raw `api.get/post` calls inline in components for domains that already have one.
- State: Zustand for client/global state (`authStore`, `uiStore`); TanStack Query for server state/caching.

### Shared types (`packages/shared/src/index.ts`)

Single file exporting all cross-package enums (`UserRole`, `VisitStatus`, `EncounterStatus`, `InvoiceStatus`, `ServiceCategory`, `NotificationType`, etc.) and DTO interfaces (`PatientSummary`, `LabourRecordDto`, `AncBookingDto`, etc.). These enums generally mirror `enum`s in `prisma/schema.prisma` — when adding a new status/category value, update both the Prisma enum and this file, then rebuild `shared` and regenerate the Prisma client.

## Conventions worth knowing

- Role checks are enforced server-side (`authorize(...)` per route) — client-side route redirects in `(dashboard)/layout.tsx` are UX only, never the security boundary.
- Controllers import `AuthRequest` from `authMiddleware` to get a typed `req.user`; use this type instead of plain `Request` in any authenticated handler.
- After any change to `packages/shared/src/index.ts`, run `npm run build --workspace=packages/shared` (or the root `npm run build`) so backend/web pick up the compiled types — `ts-node-dev`/`next dev` do not watch the shared package's source.
- After any `prisma/schema.prisma` change, run `prisma:generate` (and `prisma:migrate` for an actual migration) before the backend will type-check/run correctly.
