# Krikbuzz Live Project Guide

## Project description

Krikbuzz Live is a real-time cricket match centre. This project is being built
incrementally over five days.

## Tech stack

- `api/`: Node.js 20+, plain JavaScript ES modules, Express, PostgreSQL via Prisma ORM.
- `web/`: React, Vite, plain JavaScript/JSX, Tailwind CSS.
- Local infrastructure: Docker Compose with PostgreSQL and Redis.
- Testing: Vitest and Supertest in `api/`.

## Folder structure

- `api/`: backend application and tests.
- `api/prisma/`: Prisma schema and generated database migrations.
- `web/`: frontend application.
- `docs/`: project progress and decisions.
- `ARCHITECTURE.md`: system diagram, data model, request flow, and trade-offs.
- `docker-compose.yml`: local PostgreSQL and Redis services.

The API accepts the optional `CORS_ORIGIN` environment variable for the web
frontend origin; it defaults to `http://localhost:5173` for local development.
Vite proxies `/api` and `/ws` to the local API; use `npm run dev -- --host
0.0.0.0` in `web/` for trusted-LAN HTTP testing. Android PWA and push testing
uses `web/scripts/setup-local-https.sh`, `npm run dev:https` in `web/`, and
`npm run push:setup` followed by `npm run dev:push` in `api/`; see the README
for trusted CA installation and local key handling. Compose publishes PostgreSQL
and Redis on loopback only. The Compose `prod` profile provides two APIs, an
Nginx frontend, and a migration/seed job. The cloud override requires explicit
production database, JWT and origin settings, removes database host ports, and
expects host HTTPS termination; see the README before deploying.
`RUN_SIMULATOR=true` enables the demo and scheduled-match simulator, and `SIMULATOR_INTERVAL_MS`
controls its 250-3000 ms interval (default 3000 ms). In multi-instance
deployments, enable the simulator on exactly one API instance.
Admin match controls are mounted at `/api/admin`; they require both a valid
session and the database-backed `is_admin` flag. The web admin portal lives at
`/admin`. Admins schedule existing teams using `GET /api/admin/teams` and
`POST /api/admin/matches`; scheduled fixtures start automatically when the
simulator is enabled. The demo retains its ID and cycles through all 30 ordered
team pairings. Match lists are paginated by `GET /api/matches?cursor=<id>`;
match details and the home page show only the latest cycle. Ball replay and
WebSocket catch-up return all retained cycles after the match-wide sequence;
ball records are not pruned. Do not delete match records while their balls must
be retained, because the database cascades match deletion.
Predictions use `POST /api/matches/:id/predictions`,
`GET /api/matches/:id/predictions/me`, and `GET /api/matches/:id/leaderboard`.
Over scoring runs after the delivery is committed and is idempotent, so fan
traffic never blocks or rolls back a ball write.
Picks, leaderboard, and chat history are scoped to the current match cycle;
older demo-cycle picks, chat, and summaries are pruned after five cycles.
Prediction and chat POSTs accept an optional
expected `cycle` and return `409` if it is stale. Chat history returns
`{ cycle, messages }`; legacy chat without a known cycle remains archived.
Fan chat uses `GET`/`POST /api/matches/:id/chat` and a `chat` WebSocket event.
On the web it is a floating widget (not a tab) available across match views; sent
messages render optimistically and are reconciled by the echoed `clientId`.
Posting is limited to 5 messages per 10 seconds per user through Redis, then
moderated by a local filter, then (when configured) Gemini Decisions API scoring
(`GEMINI_API_KEY`, model `gemini-decision-2`, API version `v1beta`, block score
`>= 0.7`), with Groq (`GROQ_API_KEY`) as fallback. Provider failures fail open
to the local filter. Other LLM clients live in `api/src/ai/`.
Match AI uses `POST /api/matches/:id/ask` and
`GET /api/matches/:id/summaries`. The web match centre exposes questions and
current-cycle recaps and the latest commentary in the Match AI view, and applies
`commentary` events to the Live ball feed. `innings_summary` events and
WebSocket reconnects refresh the recaps.
The inactive live-commentary prompt uses per-ball scorecard facts, recent lines,
and simulator shot metadata; it is not yet a replay batch generator. Innings
stories are computed from completed scorecards and only generated after the
innings ends. Prompt text lives in `api/src/services/aiService.js`.
Live per-ball AI commentary is disabled. A replay source can supply commentary,
with template fallback; missing replay slots use the legacy simulator.
`REPLAY_DIR` configures replay storage, shared by Compose replicas. Admin replay
job manifests can be staged via `/api/admin/replay/jobs`; new jobs use IST
(`Asia/Kolkata`). The scheduled worker executes due jobs only when
`REPLAY_WORKER_ENABLED=true` and `REPLAY_ALLOW_LIVE_GROQ=true`; slot activation
uses a separate admin-only reviewed-candidate API/UI and is blocked while a
match is live.
`npm run replay:sample` in `api/` creates a local team-independent sample with
template commentary; it does not activate the file or call Groq.
`npm run replay:audit` in `api/` reports local metrics for every staged validated
candidate without provider calls or replay-slot activation.
Web push uses optional VAPID configuration and the service worker's push
handler; local testing keys are stored separately in ignored `.env.push.local`.
Compose passes the same optional VAPID settings to the preflight and both API
replicas. Push endpoints are limited to supported browser push services.

## Conventions

- UI theme: `#F5F3EE` page, `#FFFFFF` cards, `#E7E3DA` card borders, `#16231D` ink, `#5F6B64` muted text, deep green for primary actions, and amber `#E8A317` only for live/highlight accents.
- Use 20px desktop card padding, 16px mobile card padding, 20px card radius, 12px inner radius, and an 8px spacing grid.
- Self-host fonts with `@fontsource-variable/inter` and `@fontsource/barlow-condensed` 500/700; use tabular numerals for live values.
- Below 1024px, use one Live/Prediction/Ask bottom tab bar and one floating chat instance. At 1024px and above, use a left live column and a right sticky Prediction/Ask column with no bottom bar.
- Replay matches reject manual delivery overrides; legacy matches retain them.
- Optional AI environment variables: `GEMINI_API_KEY` for primary chat moderation; `GROQ_API_KEY`, `GROQ_API_KEY_2`, and `GROQ_API_KEY_3` for moderation fallback and other AI features; `GROQ_DAILY_REQUEST_LIMIT` for the Redis-shared per-key daily reservation cap; and `GROQ_MODERATION_MODEL`, `GROQ_COMMENTARY_MODEL`, and `GROQ_ANSWER_MODEL` for model selection.
- Seed and rerun fictional teams/players with `npm run db:seed` in `api/` (`api/prisma/seed.js`) or the deploy migration/seed workflow described in the README.

- The frontend is mobile-first. Design and verify phone layouts before desktop
  layouts; form inputs must use the available width, body text must remain
  readable at phone sizes, and interactive controls must have comfortable
  touch targets.
- Use English for code, comments, commit messages, README, and docs.
- Keep code simple and readable; comments explain why, not what.
- Add JSDoc to exported functions with params and return values.
- Use async/await and prefer named exports.
- Overs are 1-based (over 1 to 20) everywhere.
- Roles are only `fan` and `admin`; signup must never accept a role from its body.
- Validate request input explicitly because there is no type checking.
- Add libraries, folders, and supporting improvements when they provide clear value
  for security, performance, maintainability, or developer experience. Explain the
  reason before or alongside the change.
- Do not create database tables or auth code until planned.
- Authentication uses bcrypt password hashes, JWT bearer tokens returned by signup/login (also stored in an HttpOnly cookie), and a users table with `joined_at` and `is_admin`.
- Admin status is controlled only by the database `is_admin` column; no admin email or secret is read from environment variables.
- Use Prisma ORM and Prisma migrations for database access and schema changes; do not add raw SQL for application queries unless explicitly justified.
- Use Zod for request validation; keep route definitions in route modules and mount them from `app.js`.
- Prefer modern, production-proven libraries and practices when they improve the
  project. Proactively suggest relevant improvements, risks, and trade-offs instead
  of silently assuming the current approach is sufficient.
- When a request is ambiguous or has meaningful architectural trade-offs, ask a
  focused clarifying question and refine the implementation with the user's answer.
- Prioritize secure defaults, efficient database access, fast request handling,
  clear error handling, observability, and maintainable code.

## Standing rules

- After every task, update `docs/PROGRESS.md` with completed items, Done so far,
  Next, and decisions with one-line reasons.
- Update this file when structure, conventions, environment variables, endpoints,
  or technology choices change.
- Update `README.md` when setup or run steps change.
- Do not run `git commit`; the project owner commits changes.
- Finish one small task, report the summary, touched files, verification, and a
  suggested commit message, then wait for the next prompt.

