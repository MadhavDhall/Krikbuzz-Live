# Krikbuzz Live — Competition Master Plan

> Status: **Historical blueprint**, not the current implementation plan. Some
> commentary, simulator, and setup details below have since changed. For the
> current state and next replay work, use [AGENTS.md](../AGENTS.md),
> [README.md](../README.md), and [PROGRESS.md](./PROGRESS.md).

---

## 1. Where We Stand Today (Codebase Audit)

### Already built
- Monorepo scaffold (`api/`, `web/`, `docs/`, [docker-compose.yml](../docker-compose.yml) with Postgres 16 & Redis 7).
- API: Express 4, Prisma 6, Zod, bcryptjs, JWT, Vitest + Supertest ([health.test.js](../api/test/health.test.js)).
- `User` model in [schema.prisma](../api/prisma/schema.prisma) (`id`, `email`, `passwordHash`, `name`, `joinedAt`, `isAdmin`).
- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/health`, `requireAuth` middleware.
- Minimal React 18 + Vite 6 + Tailwind 3 + Zod scaffold in `web/`.

### Early gaps to fix before scaling features
| Gap found in current code | Why it matters | Planned fix |
| --- | --- | --- |
| `publicUser()` returns `isAdmin` but no `role` string | Contract & conventions expect `fan` / `admin` roles | Return both `role: user.isAdmin ? 'admin' : 'fan'` and `isAdmin` (consistent, zero ambiguity). |
| Express 4 doesn't catch async rejections in `auth.js` | Any unexpected DB failure hangs the request | Add `asyncHandler` wrapper + central JSON error handler + malformed JSON 400 handler. |
| No `requireAdmin` middleware | `POST /api/matches/:id/simulate` must be admin-only enforced server-side | Add `requireAdmin` that reads `isAdmin` from DB by `request.userId` (revoking admin takes effect immediately). |
| No CORS / Helmet / env validation for optional AI & deploy vars | Browser WS/API calls, security headers, safe startup | Add `helmet`, `cors` (configurable origin), and clean optional/mode-aware config for LLM & simulator. |
| `server.js` calls `app.listen()` directly | WebSockets need the underlying HTTP server | Switch to `http.createServer(app)` so `ws` attaches to `/ws`. |
| No Prisma `migrations/` folder yet | Reproducible DB setup across dev, CI, tests, and Docker | Create initial migration once the core schema is confirmed. |
| `signupSchema` uses `.strict()` | Rejects `{ role: 'admin' }` with 400, which could trip contract tests expecting 201 with role ignored | **Locked**: Strip unknown fields in Zod (`.strip()`) and always force `isAdmin: false` (`role: 'fan'`) server-side. |

---

## 2. Score-Weighted Strategy (100 Base + 30 Bonus Points)

| Area | Points | How we win max points |
| --- | --- | --- |
| **Realtime (WS + 50 clients <1s + replay)** | **20** | Zero-gap buffer-then-replay protocol, single-pass JSON serialization, Redis pub/sub across 2 nodes, **automated 50-client latency & replay benchmark script** proving p99 < 100ms. |
| **AI Features (commentary + Ask + guardrails)** | **18** | **Two-stage deterministic fact engine + LLM phrasing + numeric verifier** so AI *cannot* invent stats; async non-blocking commentary queue with fallback; innings summary (G2). |
| **Predictions & Leaderboard** | **15** | Atomic DB uniqueness `(userId, matchId, cycle, innings, over)`, server-side over-lock checks, transactional scoring on over end (`10` exact, `3` adjacent), live WS leaderboard push. |
| **Engineering (tests, docs, commits, UX)** | **15** | Full evaluation contract test suite, unit tests for scorecard/scoring/grounding, clean modular code, ADRs/architecture doc, polished responsive UI. |
| **Live Feed & Data Model** | **12** | Monotonic per-match `seq` assigned atomically in Postgres transaction, pure cricket scorecard engine (legal balls only, extras, run rate, wickets, fall of wickets), infinite looping `demo` match. |
| **Auth & Roles** | **10** | bcrypt (12 rounds), JWT bearer auth, DB-controlled `is_admin`, `requireAdmin`, never accepting role on signup, full integration tests. |
| **Fan Chat (RT, rate limit, AI mod)** | **10** | Redis sliding-window rate limit (5 msg / 10s → HTTP 429), two-layer moderation (fast local profanity/abuse filter + LLM moderation → HTTP 422), WS fan-out + history. |
| **Bonus (+30)** | **+30** | Offline PWA scorecard, Web Push notifications for wickets, and Voice "Ask the match" (Web Speech API, integrated last). |

---

## 3. Target System Architecture

```mermaid
flowchart LR
    Clients["Web / Mobile PWA<br/>(HTTP + WS)"] --> Nginx["Nginx Reverse Proxy<br/>(REST + /ws upgrade)"]

    Nginx --> API1["API Instance 1<br/>(Express + ws Hub)"]
    Nginx --> API2["API Instance 2<br/>(Express + ws Hub)"]

    Sim["Ball Simulator<br/>(Single Leader / Worker)"] --> DB["PostgreSQL<br/>(Prisma ORM)"]
    Sim --> Redis["Redis 7<br/>(Pub/Sub + Rate Limit + Cache)"]

    API1 <--> DB
    API2 <--> DB
    API1 <--> Redis
    API2 <--> Redis

    AI["Async AI Worker<br/>(Commentary + Summary)"] <--> Redis
    AI <--> DB
    AI --> LLM["LLM Provider<br/>(Groq default / swappable)"]
    API1 --> LLM
    API2 --> LLM
    Push["Web Push (VAPID)"] --> Clients
    AI -.-> Push
```

### Critical design invariants
1. **Single authoritative ball writer**: Each ball's `seq` is assigned inside a Postgres transaction using an atomic sequence counter on `matches.last_seq` (row-level update `increment: 1`) so two concurrent requests (simulator + admin `POST /simulate`) can never collide or skip a `seq`.
2. **Simulator runs once when scaling (G1)**: Either a separate worker process or guarded by `RUN_SIMULATOR=true` / Redis leader lock with TTL renewal, so 2 API instances never emit duplicate balls.
3. **Zero-gap WebSocket replay (M3)**:
   On `/ws?matchId=<id>&since=<seq>`:
   1. Register the socket in the match room in **`replaying` state** with a per-socket buffer.
   2. Subscribe room to Redis channel (if first local listener for that match).
   3. Query DB for all balls with `seq > since` ordered by `seq ASC`.
   4. Send each DB row while tracking `lastSentSeq`.
   5. Drain buffered live messages where `msg.seq > lastSentSeq`, in strict ascending `seq` order, de-duplicating by `seq`.
   6. Transition socket to **`live` state** (direct fan-out, pre-serialized JSON string shared across all sockets in the room).
4. **Broadcast before AI**: Ball row is committed and published to Redis **immediately** (`commentary: null`). Commentary is generated asynchronously and emitted as `{ type: "commentary", matchId, seq, commentary }`. Live score never waits on an LLM.
5. **No hallucinated numbers**: LLM receives a **precomputed JSON fact sheet** from Postgres, never raw guesses. A deterministic post-check rejects any numeric token not present in the fact sheet (or falls back to a safe template).

---

## 4. Exact Normalized Data Model (Prisma)

Keep `User` (`BigInt` id, `isAdmin`) intact and normalize teams, players, squads, matches, and balls properly.
> **Serialization note**: Match `User.id` by using `BigInt @id @default(autoincrement())` for relational entity IDs (`Team`, `Player`, `Ball`, `Prediction`, `ChatMessage`, etc.) and `String @id` for `Match.id` (required so the demo match slug is literally `"demo"`). Always serialize `BigInt` IDs to `String` in JSON responses (matching `publicUser()` in `api/src/auth.js`).

### Entity-Relationship Overview

```mermaid
erDiagram
    TEAMS ||--o{ PLAYERS : "has"
    TEAMS ||--o{ MATCHES : "team_a / team_b / batting / bowling"
    MATCHES ||--o{ MATCH_SQUADS : "fields"
    PLAYERS ||--o{ MATCH_SQUADS : "plays_in"
    MATCHES ||--o{ BALLS : "records"
    PLAYERS ||--o{ BALLS : "batter / bowler roles"
    PLAYERS ||--o{ BALLS : "striker / non_striker / bowler / dismissed"
    MATCHES ||--o{ PREDICTIONS : "accepts"
    USERS ||--o{ PREDICTIONS : "submits"
    MATCHES ||--o{ CHAT_MESSAGES : "hosts"
    USERS ||--o{ CHAT_MESSAGES : "posts"
    MATCHES ||--o{ INNINGS_SUMMARIES : "summarizes"
    USERS ||--o{ PUSH_SUBSCRIPTIONS : "owns"
```

### Exact Tables, Columns & Constraints

| Table (Prisma model) | Purpose | Key columns (`snake_case` DB column / `camelCase` Prisma field) & constraints |
| --- | --- | --- |
| `users` (`User`) *(exists)* | Auth & admin control | `id` (BigInt PK), `email` (unique), `password_hash`, `name`, `joined_at`, `is_admin` (Boolean default `false`). |
| `teams` (`Team`) | Reusable cricket teams | `id` (BigInt PK), `name` (String unique, e.g. `"India"`), `short_name` (String unique, e.g. `"IND"`), `primary_color` (nullable String, e.g. `"#0057B8"`), `logo_url` (nullable String), `created_at` (DateTime). |
| `players` (`Player`) | Reusable player profiles belonging to a team | `id` (BigInt PK), `team_id` (BigInt FK → `teams.id`), `name` (String), `short_name` (nullable String, e.g. `"V. Kohli"`), `role` (`batter` / `bowler` / `all_rounder` / `wicket_keeper`), `batting_style` (nullable String), `bowling_style` (nullable String), `created_at` (DateTime). **Index**: `(team_id)`. |
| `matches` (`Match`) | Match metadata, live state, atomic `seq` counter | `id` (String PK, e.g. `"demo"`), `title` (String), `venue` (String), `status` (`scheduled` / `live` / `completed`), `format_overs` (Int default `20`), `team_a_id` (BigInt FK → `teams.id`), `team_b_id` (BigInt FK → `teams.id`), `batting_team_id` (BigInt FK → `teams.id`), `bowling_team_id` (BigInt FK → `teams.id`), `winner_team_id` (nullable BigInt FK → `teams.id`), `current_innings` (Int default `1`), `cycle` (Int default `1` — increments on demo loop reset), `last_seq` (Int default `0` — monotonic forever), `target_runs` (nullable Int), `result_text` (nullable String), `created_at`, `updated_at`. |
| `match_squads` (`MatchSquad`) | Playing XI & batting order per match (keeps `players` reusable across matches) | `id` (BigInt PK), `match_id` (String FK → `matches.id`), `team_id` (BigInt FK → `teams.id`), `player_id` (BigInt FK → `players.id`), `batting_order` (Int `1..11`), `is_captain` (Boolean default `false`), `is_keeper` (Boolean default `false`). **Unique**: `(match_id, player_id)` and `(match_id, team_id, batting_order)`. |
| `balls` (`Ball`) | Append-only sequenced delivery log | `id` (BigInt PK), `match_id` (String FK → `matches.id`), `cycle` (Int), `seq` (Int), `innings` (Int `1`/`2`), `over` (Int `1..20`, 1-based), `ball_in_over` (Int `1..6` legal ball index; `0` or prior count tracked cleanly for extras), `legal_ball` (Boolean), `striker_id` (BigInt FK → `players.id`), **`non_striker_id` (BigInt FK → `players.id`)**, `bowler_id` (BigInt FK → `players.id`), `dismissed_player_id` (nullable BigInt FK → `players.id`), `runs_off_bat` (Int default `0`), `extras` (Int default `0`), `extra_type` (`none` / `wide` / `no_ball` / `bye` / `leg_bye`), `wicket_type` (nullable: `bowled` / `caught` / `lbw` / `run_out` / `stumped` / `hit_wicket`), `commentary` (nullable Text), `commentary_status` (`pending` / `ready` / `fallback`), `created_at` (DateTime). **Unique**: `(match_id, seq)`. **Indexes**: `(match_id, cycle, seq)` and `(match_id, cycle, innings, over)`. |

> **Schema simplification (reviewed)**: `balls.batting_team_id` and `balls.bowling_team_id` are omitted. They are derivable for each delivery from the batter/bowler's `match_squads` membership, which preserves the team assignment for that match even if a reusable player profile later changes teams. `balls.is_wicket` is also omitted because a wicket is represented by non-null `wicket_type` (and its dismissed player); keeping both would allow contradictory values.
| `predictions` (`Prediction`) | Fan over predictions | `id` (BigInt PK), `match_id` (String FK → `matches.id`), `user_id` (BigInt FK → `users.id`), `cycle` (Int), `innings` (Int `1`/`2`), `over` (Int `1..20`), `bucket` (`"0-5"`, `"6-10"`, `"11+"`), `points_awarded` (nullable Int: `10`/`3`/`0`), `scored_at` (nullable DateTime), `created_at` (DateTime). **Unique**: `(user_id, match_id, cycle, innings, over)`. **Index**: `(match_id, cycle, innings, over)`. |
| `chat_messages` (`ChatMessage`) | Moderated fan chat | `id` (BigInt PK), `match_id` (String FK → `matches.id`), `user_id` (BigInt FK → `users.id`), `text` (String), `created_at` (DateTime). **Index**: `(match_id, created_at DESC)`. |
| `innings_summaries` (`InningsSummary`) | Cached AI summary (G2) | `id` (BigInt PK), `match_id` (String FK → `matches.id`), `cycle` (Int), `innings` (Int `1`/`2`), `summary` (Text), `highlights` (Json — array of 3 strings), `created_at` (DateTime). **Unique**: `(match_id, cycle, innings)`. |
| `push_subscriptions` (`PushSubscription`) *(Bonus)* | Web Push endpoints | `id` (BigInt PK), `user_id` (BigInt FK → `users.id`), `endpoint` (String unique), `p256dh` (String), `auth` (String), `created_at` (DateTime). |

> **Why `non_striker_id` + `striker_id` + `dismissed_player_id`?**
> - Standard cricket terminology (`non_striker_id` is universally clear and matches `striker_id`).
> - Accurately tracks **current partnership**, **strike rotation** (odd runs, over changes, crossed catches), and **run-outs of the non-striker** (`dismissed_player_id = non_striker_id`).
> - Note on Prisma multiple relations to `Player` / `Team`: each FK pair needs explicit relation names (e.g. `@relation("StrikerBalls")`, `@relation("NonStrikerBalls")`, `@relation("BowlerBalls")`, `@relation("DismissedBalls")`; and `@relation("TeamAMatches")`, etc.).

> **Demo loop design note (important!)**: When `demo` loops forever after a match finishes:
> - **`seq` stays strictly monotonically increasing forever** (never resets to 1!).
> - `cycle` increments (`1 → 2 → 3...`) when a new simulated match begins, and the **scorecard engine aggregates only balls from the current `cycle`** (while emitting a `{ type: "match_reset", cycle, seq }` WS event so the UI clears the previous match cleanly). This keeps both replay ordering and scorecard accuracy rock solid.

---

## 5. Phased Implementation Plan

Each phase is sized to stay shippable, testable, and aligned with `AGENTS.md` (one small task at a time, updating `docs/PROGRESS.md` after each).

### Phase 0 — Decisions & API Hardening Foundation
- **Locked**: Zod `.strip()` removes unknown fields (including `role`/`isAdmin`) so signup always returns `201` with `role: "fan"` and `isAdmin: false` — tamper-proof and contract-test friendly.
- Add `asyncHandler`, centralized JSON error middleware, malformed-JSON 400 handler, `helmet`, `cors`.
- Update `publicUser()` to expose `role` (`'fan' | 'admin'`) alongside `isAdmin`.
- Add `requireAdmin` middleware (queries DB `isAdmin` by `request.userId`).
- Refactor `server.js` to export/use `http.createServer(app)` ready for WS attachment.
- **Exit gate**: Existing health test passes + clean error handling for 400/401/403/500.

### Phase 1 — Auth & Roles Complete (M1 · 10 pts)
- Integration tests for `signup`, `login`, duplicate email (409), wrong password (401), missing/invalid/expired bearer token (401), admin-only gate (403 for fan, 200 for admin), and verifying signup cannot elevate role.
- Optional `GET /api/auth/me` so the frontend can validate stored tokens on reload cleanly.
- Seed script for an initial `demo` match + rosters + optional helper note on promoting an admin directly in Postgres (no env-var admin secret, matching `AGENTS.md`).
- **Exit gate**: Auth test suite green; DB migration created cleanly.

### Phase 2 — Matches, Scorecard Engine, Ball Feed & Simulator (M2 · 12 pts)
- Prisma schema & migration for `teams`, `players` (with `team_id`), `matches`, `match_squads`, and `balls` (with `striker_id`, `non_striker_id`, `bowler_id`, `dismissed_player_id`). Delivery teams are resolved through match squad membership.
- Seed script populating two `teams`, their `players` (`team_id`), the `"demo"` `match`, and `match_squads` (Playing XI + batting order).
- **Pure deterministic cricket engine** (`api/src/domain/scorecard.js`):
  - Runs, wickets, legal balls, overs formatted accurately (`X.Y` where `Y ∈ 0..5`; wides & no-balls add runs/extras without incrementing legal balls or overs!).
  - Current run rate (`runs / (legalBalls / 6)` safely handling 0 legal balls), required run rate & target (2nd innings).
  - Batter stats (R, B, 4s, 6s, SR, out/not-out), Bowler stats (O, M, R, W, ECON), fall of wickets, **live striker/non-striker tracking & current partnership**, over-by-over run totals.
  - Current over state (`innings`, `over` 1–20, `lockedOvers` helper for predictions).
- **Ball persistence service** (atomic `lastSeq` increment inside Prisma transaction).
- **Realistic Ball Simulator** (`api/src/simulator/`):
  - Realistic T20 probability model (phase-aware: powerplay, middle, death overs; realistic extras & wicket rates; 2 innings with chase win/loss logic).
  - Loops `demo` forever (`cycle++`, monotonic `seq`), interval configurable (`SIMULATOR_INTERVAL_MS`, default 2500ms — guaranteed ≤ 3s).
  - Guarded so only one process runs it (`RUN_SIMULATOR` flag / Redis lock).
- Endpoints:
  - `GET /api/matches` (returns matches incl. `demo` with live summary snapshot).
  - `GET /api/matches/:id` (match detail + full scorecard + players).
  - `GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...] }` ordered ascending (validated non-negative integer `since`, default `0`; handle `cycle` cleanly).
  - `POST /api/matches/:id/simulate` (`requireAuth`, `requireAdmin`) — advances 1 ball or accepts optional override payload for deterministic testing (e.g., wicket, 4, 6, wide, no-ball).
- **Exit gate**: Unit tests covering wides, no-balls, 6th legal ball rolling over from `0.5` → `1.0`, wicket, innings switch, chase completion, run rate edge cases; API integration tests for `?since=` replay & admin-only simulate.

### Phase 3 — Realtime WebSocket Hub, Reconnect Replay & Load Test (M3 · 20 pts)
- Install `ws` and `ioredis`.
- Build `api/src/ws/hub.js`:
  - Attach `WebSocketServer` on path `/ws`.
  - Parse `?matchId=<id>&since=<seq>` (validate match exists; reject invalid with clear close code).
  - Implement **buffer → DB catch-up → drain > lastSentSeq → live** state machine per socket.
  - Support message types: `ball`, `commentary`, `prediction_scored`, `leaderboard`, `chat`, `innings_summary`, `match_reset`, `presence` (viewer count!).
  - Heartbeat ping/pong (30s) to reap dead sockets & avoid memory leaks.
  - Pre-serialize broadcast JSON once per event across all connected sockets in a room.
  - Backpressure guard: check `ws.bufferedAmount` so one slow client never stalls the other 49+.
- Event bus abstraction (`api/src/realtime/bus.js`) backed by Redis Pub/Sub (dedicated pub + sub clients), falling back cleanly in isolated unit tests.
- Redis snapshot cache for hot `GET /api/matches/:id` reads (micro-cache invalidated on each ball).
- **Automated 50-client WS load & reconnect test** (`api/scripts/ws-load-test.js`):
  - Spawns 50 simultaneous clients, triggers balls, measures min/p50/p95/p99 fan-out latency (asserts < 1000ms), disconnects 15 clients mid-stream, emits balls, reconnects with `since=<lastSeq>`, verifies zero missing balls, zero duplicates, strict ordering.
- **Exit gate**: 50-client benchmark & automated reconnect integration test green with printed latency stats.

### Phase 4 — Predictions Engine & Live Leaderboard (M4 · 15 pts)
- Prisma schema & migration for `predictions`.
- Pure scoring module (`api/src/domain/predictions.js`):
  - Buckets: `"0-5"`, `"6-10"`, `"11+"` (ordered `[0, 1, 2]`).
  - Scoring: exact bucket = **10 pts**, adjacent bucket = **3 pts**, otherwise **0 pts**.
  - Lock rule: an over is locked once any delivery with `(innings, over)` exists (or match/innings has moved past it). Can predict upcoming overs before they begin.
  - Edge case on demo match loop: scope prediction uniqueness/scoring cleanly by `cycle` so old loop predictions never block new loop overs.
- Trigger automatic transactional scoring immediately when an over completes (6th legal ball) and broadcast `{ type: "leaderboard", matchId, ... }` + per-over summary over WS.
- Endpoints:
  - `POST /api/matches/:id/predictions` (`requireAuth`) `{ innings, over, bucket }`:
    - Validates bucket enum & `over` in `1..20`, `innings` in `1..2`.
    - Returns `409 Conflict` if already predicted for that over or if over is already locked.
  - `GET /api/matches/:id/predictions/me` (`requireAuth`) — fan's own predictions & results for UI badges.
  - `GET /api/matches/:id/leaderboard` — aggregated points, exact hits, adjacent hits, rank, paginated/top-N.
- **Exit gate**: Unit tests for exact/adjacent/miss scoring + API tests for locking, double-prediction rejection (409), and automatic leaderboard updates.

### Phase 5 — Fan Chat, Rate Limit & AI Moderation (M5 · 10 pts)
- Prisma schema & migration for `chat_messages`.
- **Redis sliding-window / sorted-set rate limiter**: 5 messages per 10 seconds per user (shared across all API instances!). Exceeding returns **HTTP 429** with `Retry-After`.
- **Two-layer moderation**:
  1. Fast deterministic pre-filter (slurs, obvious abuse patterns, empty/spam) — instant 422, saves LLM calls & latency.
  2. LLM moderation classifier (strict JSON `{ allowed: boolean, reason: string }`) with short timeout. Abusive messages return **HTTP 422** with clear reason and are NOT saved or broadcast.
  3. **Locked**: Fail-open to the fast local profanity/abuse filter if Groq moderation times out or errors so live chat stays responsive during LLM hiccups (log metric/warning for observability).
- Endpoints:
  - `GET /api/matches/:id/chat?limit=50` — recent history (for new joins & reloads).
  - `POST /api/matches/:id/chat` (`requireAuth`) `{ text }` — rate-limit → moderate → persist → Redis publish → WS broadcast `{ type: "chat", message }`.
- **Exit gate**: Tests proving 6th message in 10s returns 429, abusive message returns 422 and is not persisted/broadcast, clean message persists & fans out via WS.

### Phase 6 — Grounded AI Suite (M6 · 18 pts + G2)
- **Locked provider**: **Groq** as the default ultra-low-latency provider behind a swappable `llmClient` interface (plus a mock mode for deterministic unit/contract tests so CI never flakes or burns quota).
  - Recommended split: fast/small model for ball commentary & chat moderation, stronger/instruction-following model for grounded "Ask the match" & innings summaries.
- **6a. Non-blocking Ball Commentary**:
  - Triggered async after ball publish (concurrency-limited queue so bursts never overload the LLM).
  - Input: **strictly structured delivery data** (batter, bowler, runs, extra, wicket, current score, phase).
  - Prompt forbids inventing prior match events or fake stats.
  - Fallback crisp template if LLM times out (>3s) or errors.
  - Persists to `balls.commentary` and broadcasts `{ type: "commentary", matchId, seq, commentary }`.
- **6b. "Ask the match" (`POST /api/matches/:id/ask { question }`)**:
  - **Stage 1 — Deterministic Fact Sheet Builder**: Computes exact scoreboard, top scorers, best bowlers, strike rates, economies, partnerships, fall of wickets, boundary counts, last 6 balls, extras, over summaries directly from Postgres (current cycle).
  - **Stage 2 — Scope & Answerability Guard**: Detects unanswerable/off-topic questions (weather, head-to-head history, player salaries, future outcomes, unrelated trivia) and refuses cleanly.
  - **Stage 3 — Grounded LLM Synthesis**: Strict system prompt: *"Answer only from the JSON facts below. Quote every number verbatim. Do not infer, extrapolate, or compute missing metrics. If not answerable from the facts, say you don't have that data."*
  - **Stage 4 — Numeric Claim Verifier**: Extracts numeric values in the LLM output and checks they match allowed numbers in the fact sheet. If any ungrounded number appears, swap to a deterministic refusal/fact response and log the guardrail hit (great metric to mention in the walkthrough!).
  - Returns `{ answer, grounded: true, factsUsed: [...] }` (keeps required `{ "answer": "..." }` contract intact).
- **6c. AI Innings Summary (G2)**:
  - On innings 1 end and match end, generate a concise summary + exactly 3 highlights grounded in the completed innings fact sheet, persist in `innings_summaries`, emit `{ type: "innings_summary", ... }`, expose `GET /api/matches/:id/summaries`.
- **Exit gate**: Automated grounding tests (e.g., "who is the top scorer?" matches exact DB value; "what's the weather in Mumbai?" refused; "who won the 2011 World Cup?" refused; simulated LLM hallucination caught by numeric verifier).

### Phase 7 — Broadcast-Grade Mobile-First Frontend (M7)
- **Status: COMPLETED**
Visual & interaction goals so it looks like a flagship competition entry:
- **Design language (Locked)**: **Classic crisp light cricket scorecard style (Cricbuzz-inspired)** — clean white/soft-gray cards, sharp hairline borders, iconic cricket-green (`#009270`-style) header & live accents, crisp dark ink typography, high-contrast ball badges (`4`, `6`, `W`, `WD`, `NB`), and `tabular-nums` on every score/rate/over so digits never jump.
- **Mobile-first layout** (responsive desktop split-pane: Scoreboard + Feed left, Predictions/Chat/Ask/Leaderboard tabbed right; clean sticky bottom nav on phone):
  1. **Sticky Live Scoreboard Header**: Teams, score/wickets, overs (`12.4`), CRR, RRR & target (2nd innings), current partnership, live batters & bowler strip, viewer count, and real-time **Connection Pill** (`Live` / `Reconnecting` / `Catching up +N balls`).
  2. **Over Strip & Mini Worm/Manhattan Chart**: Lightweight inline SVG showing over-by-over run bars (highlighting wicket overs & the fan's predicted bucket!).
  3. **Ball-by-Ball Commentary Feed**: Virtualized/capped smoothly, instant colored pill (`0`, `1`, `2`, `4`, `6`, `W`, `WD`, `NB`), live shimmer transitioning to AI commentary when `{ type: "commentary" }` arrives without re-jumping scroll.
  4. **Predictions Card**: Big thumb-friendly `0-5` / `6-10` / `11+` buttons for the next unlocked over, clear locked indicator once over starts, instant post-over result toast (`+10 Exact!` / `+3 Close!`).
  5. **Leaderboard Tab**: Highlighting current user's rank, points, accuracy streak, live animated rank changes.
  6. **Fan Chat Tab**: Realtime stream, inline 429 cooldown indicator & friendly 422 moderation error feedback (never silently swallows errors).
  7. **"Ask the Match" Drawer / Tab**: Suggested quick-prompt chips ("Top scorer?", "Last 6 balls?", "Best bowler?", "Required run rate?"), grounded answer cards with subtle "Verified from match data" badge, clear refusal styling for unanswerable questions.
  8. **Innings Summary Banner/Modal (G2)**: 3 crisp highlight bullets when an innings finishes.
  9. **Admin Controls Panel** (shown only when `user.role === 'admin'`): One-tap "Next Ball", "Trigger Wicket", "Hit Six", "Wide/No-Ball" buttons calling `POST /api/matches/:id/simulate` — super helpful during the live demo!
- **Resilience & Accessibility (M7)**:
  - Exponential backoff WS reconnect passing exact `lastSeenSeq` + dedup Map.
  - Loading skeletons, empty states, clear error banners with retry actions.
  - Semantic landmarks, keyboard navigation (tabs, drawers, Enter-to-send), `aria-live="polite"` score updates (`assertive` for wickets), visible focus rings, AA+ color contrast.
- **Exit gate**: `npm run build` clean, mobile (390px) & desktop (1440px) checks, reconnect demo verified live (toggle network offline → wait 3 balls → reconnect → zero missed balls!).

### Phase 8 — Horizontal Scaling, Dockerfiles & Cloud Deploy (G1)
- Multi-stage `Dockerfile`s for `api/` and `web/`.
- `nginx.conf` reverse-proxying `/api` and `/ws` (proper `Upgrade` / `Connection` headers, timeouts) across **2 API replicas** (`api-1`, `api-2`) sharing Postgres & Redis, with simulator running as a single worker.
- Update `docker-compose.yml` (full-stack local prod-like profile + dev profile).
- First live deployment to **AWS EC2** (as tracked in [PROGRESS.md](./PROGRESS.md)) with Docker Compose + Nginx, HTTPS/WSS (`wss://`), environment secrets management, health checks, and smoke test script.
- **Exit gate**: Kill/restart one API replica or connect 2 clients to different replicas → both receive every ball & chat message via Redis Pub/Sub!

### Phase 9 — High-ROI Bonus Features (+30 pts)
**Locked order**:
1. **Offline PWA Scorecard**: Web app manifest, installable icons, service worker caching app shell + latest scorecard snapshot in IndexedDB/localStorage, graceful "Offline — showing last score" banner.
2. **Wicket Push Notifications**: `web-push` with VAPID keys, opt-in bell toggle, `push_subscriptions` table, server dispatches push on wicket events (only when subscribed, never blocks the ball feed!).
3. **Voice "Ask the match" (integrated last)**: Mic button using browser Web Speech API (`SpeechRecognition`) → feeds straight into `/api/matches/:id/ask` → live transcript + optional spoken answer (`speechSynthesis`) with text fallback for unsupported browsers.

### Phase 10 — Final Verification & Competition Readiness
- [x] Full **evaluation contract test suite** verifying every single required endpoint & WS contract end-to-end.
- [x] Run **50-client WS load & reconnect benchmark** against the running stack (including multi-instance mode) and record measured p50/p95/p99 latency in `docs/BENCHMARKS.md`.
- [x] Update `README.md` (1-command Docker setup, API contract table, env vars, demo credentials note, architecture diagram).
- [x] Prepare a concise 2-minute live demo script (reconnect catch-up, admin wicket push, prediction lock + score, chat 422 + 429, Ask grounded vs refusal, 2-instance scale).

---

## 6. Walkthrough Cheat Sheet (Baked Into the Design)

| Judge question | Our concrete, code-backed answer |
| --- | --- |
| **How does a reconnecting fan get missed balls?** | Client tracks highest `seq` and connects to `/ws?matchId=demo&since=<seq>`. Server registers socket in `replaying` mode (buffering live Redis messages) → queries Postgres `seq > since ORDER BY seq ASC` → streams DB rows tracking `lastSentSeq` → drains buffered messages with `seq > lastSentSeq` → switches to `live` mode. Client also deduplicates by `seq`. Result: zero gaps, zero duplicates, strict order even if a ball lands mid-replay. |
| **How do you stop the AI from inventing stats?** | Four layers: (1) Postgres computes an exact deterministic JSON fact sheet (LLM never sums runs/overs), (2) scope guard refuses off-topic/unanswerable prompts, (3) strict system prompt forbids inventing or extrapolating numbers, (4) post-generation numeric claim verifier rejects any number not present in the fact sheet and falls back to a deterministic answer. |
| **What breaks first at 100,000 fans?** | At 100k concurrent WS connections: (1) **single Node event loop & RAM/FD limits** (each socket consumes memory & file descriptors — horizontal scaling behind L4/L7 LB with ~10–20 WS pods + tuning `ulimit -n` & kernel `tcp_tw_reuse`), (2) **Postgres read storms** on reconnect bursts (thundering herd of `SELECT ... WHERE seq > X` — solve with Redis ring-buffer stream caching the last ~200 balls per match + read replicas + CDN edge caching for static/snapshot REST), (3) **JSON serialization & Redis pub/sub fan-out** (pre-serialize once per node, shard Redis channels/Cluster or use dedicated push gateways / NATS), (4) **LLM rate limits & latency** for chat moderation/commentary (decouple via queues, batch/cache commentary per ball once, never per user!). |

---

## 7. Locked Decisions Log

| Decision | Choice |
| --- | --- |
| Implementation Owner | **Copilot** executes the phases from this plan |
| Deployment Target | **AWS EC2 + Docker Compose + Nginx** (2 API instances + Redis Pub/Sub), matching [PROGRESS.md](./PROGRESS.md) |
| Database Normalization | Dedicated **`teams`** table, **`players.team_id`** FK, **`match_squads`** join table, **`balls.striker_id` + `balls.non_striker_id`** (+ `bowler_id`, `dismissed_player_id`); delivery team IDs are derived from match squads |
| LLM Provider | **Groq** (default, ultra-low latency) behind a swappable provider interface + mock mode for tests |
| Bonus Features (+30 pts) | **1. Offline PWA Scorecard**, **2. Web Push for wickets**, **3. Voice "Ask the match"** (last) |
| Signup extra fields (`role`) | **Strip unknown fields** (`.strip()`) and always force `isAdmin: false` (`role: "fan"`) |
| Chat moderation on LLM timeout | **Fail-open** with fast local profanity/abuse filter so live chat stays available |
| UI visual style | **Classic crisp light cricket scorecard style** (Cricbuzz-inspired, `tabular-nums`, cricket-green header) |
