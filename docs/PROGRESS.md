# Progress

## 5-day plan

- [x] Day 1: setup, DB schema, auth (signup/login/roles)
- [ ] Day 2: ball simulator, balls API, scorecard logic, `?since=` replay
- [ ] Day 3: WebSocket hub, Redis pub/sub, reconnect replay, Dockerfiles + Nginx, first deploy to EC2
- [ ] Day 4: predictions, leaderboard, chat with rate limit
- [ ] Day 5: AI features (commentary, ask, moderation), UI polish, docs, fixes

## Done so far

- [x] Created the monorepo structure and local PostgreSQL/Redis Compose setup.
- [x] Created the minimal API scaffold and health endpoint test.
- [x] Created the minimal React/Vite/Tailwind web scaffold.
- [x] Added the users schema, password hashing, JWT signup/login, and bearer-token middleware.
- [x] Switched database access and schema management to Prisma ORM and Prisma migrations.
- [x] Added modular auth routes and Zod request validation for API and future web validation.

- [x] Finalized the full-stack architecture, normalized Prisma schema, and phased plan in `docs/PLAN.md`.
- [x] Reviewed the planned ball schema: removed redundant per-ball team IDs and the duplicate wicket boolean; team attribution comes from match squads and wicket state from dismissal details.
- [x] Completed Phase 0 API hardening: async error handling, centralized JSON errors, Helmet, CORS, role-aware public users, DB-backed admin middleware, and HTTP server factory.
- [x] Added Phase 0 integration coverage for malformed JSON (400), missing bearer auth (401), non-admin access (403), unexpected async errors (500), and security headers.

## Next

- Begin Phase 2 (teams, players, demo match/rosters, scorecard engine, and ball feed).
- Verify the responsive auth and dashboard layouts at 390px and 1440px during Phase 2 frontend work.

## Decisions log

- Use Tailwind CSS v3 configuration for a simple, explicit Vite scaffold.
- Use named Docker volumes so local PostgreSQL and Redis data survives container recreation.
- Require all API environment variables at startup so configuration errors fail early.
- Use `bcryptjs` for password hashing to avoid native build requirements during local setup.
- Keep `is_admin` database-controlled; signup never accepts or derives a role/admin flag.
- Use Prisma ORM for future tables and migrations because the project will grow beyond the initial users table.
- Use Zod on both API and web packages so validation can follow the same library across the stack.
- Allow well-justified libraries and proactive engineering improvements because the project values secure, fast, maintainable production code.
- Use Groq behind a swappable LLM interface (+ mock mode) for low-latency commentary, chat moderation, and grounded Q&A.
- Strip unknown fields on signup (always forcing `isAdmin: false` / `role: "fan"`) so tampering fails silently and contract tests expecting `201` remain safe.
- Fail open to a fast local profanity/abuse filter on chat moderation LLM timeouts so live chat stays responsive.
- Normalize the database with `teams`, `players.team_id`, `match_squads`, and balls carrying batter/bowler/dismissal references; derive delivery teams from match squads and represent wickets with dismissal details.
- Target AWS EC2 + Docker Compose + Nginx with 2 API replicas and Redis Pub/Sub for deployment.
- Use a classic crisp light Cricbuzz-inspired scorecard UI; ship Offline PWA and Wicket Web Push bonuses before Voice "Ask the match".
- Use an explicit API-local Vitest config so tests are isolated from unrelated parent workspace configuration.
- Use `CORS_ORIGIN` as an optional browser-origin setting with a permissive local default; deployments should set it explicitly.
- Phase 1 keeps the seed script user-only because match and roster tables are introduced in Phase 2; this prevents unplanned schema tables.
- The web app uses a responsive auth screen and authenticated live-centre shell, with `/api/auth/me` validation on reload so stale tokens fail cleanly.
- Cookie authentication uses an explicit frontend origin for credentialed CORS; the local default is `http://localhost:5173`.
- The frontend is mobile-first, with responsive phone verification, full-width form controls, readable text, and comfortable touch targets as project conventions.

## Phase 1 completed

- [x] Added `GET /api/auth/me` with database revalidation and 401 handling when an account is removed.
- [x] Added auth/roles integration coverage for signup, role tampering, duplicate email, login, invalid/expired tokens, `/me`, and admin access.
- [x] Added the initial Prisma users migration and an optional non-admin fan seed script.
- [x] Added responsive signup/login UI, token reload validation, role badge, sign-out, and authenticated Phase 2 preview cards.
- [x] Refactored the frontend into focused app, API, storage, auth-form, brand, and dashboard modules; login now accepts any non-empty password and shows clear account/password errors.
- [x] Fixed local PostgreSQL resolution by using `127.0.0.1` instead of IPv6-sensitive `localhost`.
- [x] Replaced browser token storage with an HttpOnly session cookie, credentialed CORS, logout endpoint, and React `AuthProvider` containing only fan name/email details.
- [x] Normalized frontend auth errors: 401 responses show invalid credentials, 409 responses show duplicate-account feedback, and 500 responses show internal-server feedback only.
- [x] Added a clear `EADDRINUSE` startup message when another API process already occupies the configured port.
- [x] Moved Docker PostgreSQL to host port `5433` because the local PostgreSQL service occupied `5432`, then aligned the API connection URL.
- [x] Improved the frontend with phone-first responsive auth and dashboard layouts, safe-area spacing, full-width controls, and 44px+ touch targets.

