# Architecture (M0 baseline)

## Monorepo boundaries

```text
apps/web      → UI only. Consumes @app/api-client. Never imports backend packages.
apps/api      → Hono + oRPC. Owns use cases, authorization and transactions.
apps/worker   → Scheduled jobs. Reuses @app/database, never imports apps/api.
packages/*    → Shared building blocks with a single direction of dependency.
```

Dependency direction:

```text
apps/web ──► api-client ──► api-contract
    │
    └────► components, messages, permissions

apps/api ──► auth, database, env, shared, logger, permissions
apps/worker ─► database, env, shared, logger
```

`pnpm --filter @app/api arch` enforces two rules:

1. `apps/api/src/modules/**/domain/**` must not import Hono, oRPC, Drizzle, Zod or HTTP/database platform code.
2. `apps/web` must not import `@app/database`, `@app/auth` or `@app/api`.

## Backend module layout

Each bounded context follows the same four layers:

```text
apps/api/src/modules/<context>/
├── domain/           entities, value objects, policies, ports
├── application/      use cases, DTOs, mappers
├── infrastructure/   Drizzle repositories, adapters
└── presentation/     oRPC procedures and transport schemas
```

Planned contexts: identity, debate-room, membership, team-assignment,
debate-execution, voting, results, moderation, notification.

M0 implemented the identity baseline (Better Auth + profiles). M1 adds the
identity module:

```text
apps/api/src/modules/identity/
├── domain/profile.ts                 username/display name/bio validation
├── application/
│   ├── ports/profile-repository.ts
│   ├── use-cases/get-profile.ts
│   ├── use-cases/update-profile.ts
│   └── mappers/user-profile-mapper.ts
├── infrastructure/persistence/drizzle-profile-repository.ts
└── presentation/users-router.ts      oRPC procedures
```

Profiles are created lazily on first read, so pre-existing Better Auth users do
not need a backfill migration. Updating `displayName` also updates the Better
Auth user name to keep the session header consistent.

M2 adds the debate-room context as the first domain slice:

```text
apps/api/src/modules/debate-room/
├── domain/room.ts                    configuration validation and lifecycle
├── application/
│   ├── ports/room-repository.ts
│   ├── room-access.ts                load + host authorization
│   ├── use-cases/{create,get,list,update,publish,cancel}-room.ts
│   └── mappers/room-mapper.ts
├── infrastructure/persistence/drizzle-room-repository.ts
└── presentation/rooms-router.ts      oRPC procedures
```

Room visibility and transitions are domain rules: drafts and cancelled rooms are
only readable by the host, published rooms are public, and only drafts can be
edited. The lifecycle is `DRAFT → PUBLISHED → CANCELLED` for M2; starting and
completing debates arrive with execution and results. `rooms.list` aggregates
participant/spectator counts for cards, supports status/search/joinable/sort
filters, and ignores non-public status filters for public discovery so drafts
and cancelled rooms never leak.

Transport errors are mapped once in `platform/orpc/errors.ts`, so future
contexts share the same domain/application → HTTP status translation.

M3 adds the membership context:

```text
apps/api/src/modules/membership/
├── domain/membership.ts              joinable states, host rules, capacity
├── application/
│   ├── ports/membership-repository.ts
│   ├── use-cases/{join,leave}-room.ts
│   ├── use-cases/list-members.ts
│   └── mappers/membership-mapper.ts
├── infrastructure/persistence/drizzle-membership-repository.ts
│                                     repository + room participation reader
└── presentation/memberships-router.ts
```

Participants are capped at `teamSize × 2` (both sides) and spectators are
unlimited. The join transaction locks the room row before counting, so two
concurrent joins cannot exceed capacity. Joining is idempotent for the same
role; switching roles requires leaving first. The `team` column is intentionally
left nullable until team assignment lands in M4. Hosts can remove a participant
or spectator with `memberships.remove` while assignment is still open; removal
locks after finalization and notifies the removed member with
`MEMBER_REMOVED`.

`rooms.get` composes the debate-room and membership contexts through the
`RoomParticipationReader` port, which supplies counts and the viewer role
without coupling the room domain to membership persistence.

M4 adds the team-assignment context:

```text
apps/api/src/modules/team-assignment/
├── domain/assignment.ts              editable states, team caps, balancing
├── application/
│   ├── use-cases/auto-assign-teams.ts
│   ├── use-cases/set-team.ts
│   ├── use-cases/finalize-assignments.ts
│   └── mappers/assignment-mapper.ts
└── presentation/assignments-router.ts
```

Auto-assignment greedily fills the team with fewer members first, so six
participants in a 3v3 room become 3 PRO / 3 CONTRA. Manual host overrides are
capped per team. Finalization requires both teams to be full and balanced, then
writes `assignment_finalized_at`; after that, membership joins/leaves and team
changes are rejected. The room detail exposes `teamCounts` and the viewer's own
team through the roster.

M5 adds the debate-execution context:

```text
apps/api/src/modules/debate-execution/
├── domain/round.ts                   deadlines, round state, submission rules
├── application/
│   ├── ports/{round,submission}-repository.ts
│   ├── use-cases/{start-debate,advance-round,list-rounds}.ts
│   ├── use-cases/{create-submission,list-submissions}.ts
│   └── mappers/execution-mapper.ts
├── infrastructure/persistence/drizzle-{round,submission}-repository.ts
└── presentation/rounds-router.ts
```

Starting a debate creates all configured rounds and opens the first one with a
submission deadline derived from `submissionDurationMinutes`. A participant may
submit exactly one argument per round while it is open; the unique
`(round_id, author_id)` constraint backs the domain rule. Before a round closes,
only the author and host can read its submissions; afterwards they become
public. Hosts can advance early when every participant has submitted, and the
worker `round.deadline` job closes expired rounds and opens the next PENDING one
on the Cloudflare cron / local loop.

M6 adds the voting context:

```text
apps/api/src/modules/voting/
├── domain/vote.ts                    window, eligibility, reveal rules
├── application/
│   ├── ports/vote-repository.ts
│   ├── use-cases/{cast,get-summary}-vote.ts
│   └── mappers/vote-mapper.ts
├── infrastructure/persistence/drizzle-vote-repository.ts
└── presentation/votes-router.ts
```

Rounds now move `OPEN → VOTING → CLOSED`. The worker opens voting at the
submission deadline and closes it at `votingDeadline`, opening the next PENDING
round in the same tick. The host can drive the same transitions early. The host
always votes; spectators vote when `spectator_voting_enabled` is on; participants
are rejected. `(round_id, voter_id)` is unique, so the database enforces one
vote per round. Totals stay hidden for non-hosts until the round is CLOSED,
while each voter can still see their own choice.

M7 adds the results and moderation contexts:

```text
apps/api/src/modules/results/
├── domain/result.ts                  round/room outcome rules
├── application/
│   ├── ports/result-repository.ts
│   ├── use-cases/{finalize-round,finalize-room,get-room-results}.ts
│   └── mappers/result-mapper.ts
├── infrastructure/persistence/drizzle-result-repository.ts
└── presentation/results-router.ts

apps/api/src/modules/moderation/
├── domain/{report,permissions}.ts
├── application/
│   ├── ports/report-repository.ts
│   ├── use-cases/{create,list,resolve}-report.ts
│   └── mappers/report-mapper.ts
├── infrastructure/persistence/drizzle-report-repository.ts
└── presentation/reports-router.ts
```

Round finalization is host-only and requires a closed round with at least one
vote; the outcome is `PRO`, `CONTRA` or `DRAW`. Room finalization requires every
round to be closed and finalized, aggregates round wins, writes the overall
result and moves the room to `COMPLETED`.

Reports can target a room or one of its submissions. The moderation queue is
readable with `MODERATION_REVIEW` and resolvable with `MODERATION_ACTION`; the
roles package keeps those capabilities separate, and a resolved report cannot
be resolved again. Resolving with hiding marks the submission's `hidden_at`,
`hidden_by_id` and `hidden_reason` in the same transaction and notifies
moderators on report creation. Room pages expose the results panel and report
form, while `/moderation` is the protected queue.

M9 adds public profiles to the identity context:

```text
apps/api/src/modules/identity/
├── domain/public-profile.ts          public room status/limit policy
├── application/
│   ├── ports/public-profile-repository.ts
│   ├── use-cases/get-public-profile.ts
│   └── mappers/public-profile-mapper.ts
└── infrastructure/persistence/drizzle-public-profile-repository.ts
```

`users.getPublicProfile` is an anonymous-read RPC keyed by username. It returns
profile fields, activity counts, recent hosted/joined public rooms and recent
arguments from closed rounds. Hidden submissions and non-public rooms
(`DRAFT`, `CANCELLED`) are filtered in SQL; the web route
`/_public/users/$username` renders the profile and names across room, roster,
moderation and submission views link to it.

### Worker automation (M10)

```text
apps/worker/src/
├── jobs.ts                    scheduled job orchestration
├── notification-dispatch.ts   digest grouping, rendering, Resend delivery
└── run.ts                     local minute loop
```

The worker runs six independent jobs every minute:

- `round.deadline` moves expired `OPEN` rounds to `VOTING` and notifies members.
- `voting.close` closes expired `VOTING` rounds, opens the next `PENDING`
  round and notifies members.
- `results.finalize` finalizes closed rounds that have votes, then completes
  rooms once every round is closed and finalized; each write notifies members
  and logs a `SYSTEM` audit event. Rounds without votes are left for the host.
- `deadline.reminders` sends one `DEADLINE_REMINDER` per round within the
  configured lead window (`DEADLINE_REMINDER_MINUTES`, default 15): pending
  participants before submissions close, and the host plus non-voting eligible
  spectators before voting closes. Per-round reminder timestamps prevent repeats.
- `notification.dispatch` selects unread notifications with `emailed_at IS
  NULL` older than 60 seconds, joins the recipient email and notification
  preferences, skips users who disabled the digest or muted that notification
  type, groups at most 20 notifications per user and 50 users per tick, sends
  one Resend email digest per user, and marks `emailed_at` only after delivery.
  Failures are logged with redacted errors and remain pending for retry.
- `retention.cleanup` removes expired read notifications, resolved reports and
  audit events.

Each job records its own `{ name, executed, reason }` result so one failing job
does not stop the others. Without `DATABASE_URL` every job reports a skip;
production without `RESEND_API_KEY` skips notification dispatch without marking
rows as emailed, while non-production runs log dev deliveries.

Notification preferences live in `notification_preferences` (one row per user,
created on first save) and are managed through `notifications.getPreferences`
and `notifications.updatePreferences`. Muted types are validated against the
shared catalogue and normalized into canonical order; the worker applies the
same filter in SQL so muted rows never consume the 500-row tick budget. Each
recipient row also carries an opaque `email_unsubscribe_token`; the worker
creates one lazily before sending, includes a `/unsubscribe?token=...` link in
the digest, and `notifications.unsubscribe` (anonymous) flips
`email_digest_enabled` off for valid tokens.

## Hardening

```text
apps/api/src/platform/
├── observability/  structured request logs, metrics registry, /metrics
└── rate-limit/     in-memory + Upstash limiters, Hono middleware
```

`requestLogging()` records `http_requests_total` and duration counters, emits a
JSON access log with the request id, and echoes `x-request-id`. `/metrics`
renders the registry in Prometheus text format.

Rate limiting runs before the auth and RPC routes. RPC keys use the session
cookie (hashed, falling back to IP) so users behind a shared NAT keep their own
bucket; auth keys use the client IP. Both return rate-limit headers and a `429`
with `retry-after`. The in-memory limiter is per-process; Upstash Redis is used
when `UPSTASH_REDIS_REST_URL`/`TOKEN` are set.

Notifications are written by the notification service after successful
mutations (membership, assignment, execution, results, moderation) and directly
by the worker for deadline-driven round transitions. Each notification stores
its type, room/round references and read state; the UI exposes a header unread
count plus `/notifications`.

## Frontend architecture

The frontend intentionally uses **Vite + React 19 + TanStack Router** (SPA)
instead of the Next.js recommendation in the product architecture document. This
matches the previous monorepo projects and keeps deployment as static Workers
Assets.

```text
apps/web/src/
├── routes/            file-based TanStack Router routes
│   ├── __root.tsx
│   ├── _public/       public layout + explore, room detail, auth pages
│   └── _authenticated/ protected profile, My Debates, create/edit room
├── libs/
│   ├── orpc/          typed client + TanStack Query utils
│   └── api/           query helpers
├── styles.css         Tailwind 4 entry, imports @app/components theme
└── main.tsx           QueryClient + RouterProvider
```

Rules:

- Route files compose features; they do not contain backend logic.
- Cross-cutting client utilities live in `src/libs/*`.
- Shared UI primitives live only in `@app/components` (see below).
- Feature-specific components stay next to their route until reused by another app.

## shadcn/ui package

`packages/components` (`@app/components`) is the single source of UI primitives:

```text
packages/components/
├── components.json
├── theme.css                 design tokens
└── src/
    ├── ui/                   button, card, input, dialog, table, ...
    ├── hooks/                non-business hooks
    └── lib/utils.ts          cn()
```

Consumption:

```tsx
import { Button } from "@app/components/ui/button";
import { Card, CardContent } from "@app/components/ui/card";
```

Adding a primitive:

```bash
pnpm dlx shadcn@latest add dialog -c packages/components
```

Tailwind scans the package through `@source "../../../packages/components"` in
`apps/web/src/styles.css`, and the design tokens are imported from
`@app/components/theme.css`. React is a peer dependency to avoid duplicate
instances.

## API contract

`packages/api-contract` is the only shared API surface:

- procedure definitions (`health.check`, `auth.getSession`, `users.*`, `rooms.*`)
- Zod input/output schemas
- public DTO types

`packages/api-client` creates the typed client and TanStack Query utils. The API
implements the contract with `implement(contract)` so drift becomes a type error.

## Runtime and deployment

- **Local:** Node (`apps/api/src/main.ts`) + Vite dev server, Postgres and Mailpit in Docker.
- **Docker:** API/worker image + nginx web image; nginx proxies `/rpc` and `/api`.
- **Cloudflare:** API Worker (`src/worker.ts`), static web assets, cron worker.
- **Database:** local Postgres via `pg`; Neon via `@neondatabase/serverless`.
  Driver selection is automatic based on the database host.
