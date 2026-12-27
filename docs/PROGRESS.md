# Progress

## 5-day plan

- [x] Day 1: setup, DB schema, auth (signup/login/roles)
- [x] Day 2: ball simulator, balls API, scorecard logic, `?since=` replay
- [x] Day 3: WebSocket hub, Redis pub/sub, reconnect replay, Dockerfiles + Nginx; deployed and verified on EC2 with HTTPS/WSS
- [x] Day 4: predictions, leaderboard, chat with rate limit
- [x] Day 5: AI features (commentary, ask, moderation), UI polish, docs, fixes

## Done so far

- [x] Deployed GitHub revision `8736cc1` to the existing EC2 instance, backed up PostgreSQL, applied three additive migrations, and verified healthy replicas, HTTPS/WSS, push endpoint, and an advancing live match.
- [x] Replaced the EC2 database with a local snapshot and copied all replay data, including three active slots; verified a live delivery and commentary against its replay.
- [x] Moved the latest ball commentary above the tab-specific columns so one live-updating card remains visible in Live, Predict & ranks, and Ask the match on phones and desktops.
- [x] Kept the match centre mounted during reconnect and cycle snapshot loading, refreshed missed match/chat/recap/prediction data on subscription, and retried an initially offline load when the browser comes online.
- [x] Preserved directory cards during failed background refreshes, prevented duplicate reconnecting sockets, and guarded against out-of-order match snapshot responses.
- [x] Preserved balls across demo cycles and exposed all retained balls after the match-wide cursor over HTTP and WebSocket; WebSocket ball events now include top-level `seq`, and signup/login return bearer tokens alongside the existing cookie.
- [x] Kept the web match view scoped to its current cycle, preserved the reconnect cursor across resets, and added live-match fallback for missing match routes.
- [x] Verified seven actual demo cycles on disposable PostgreSQL and Redis, including retention beyond five cycles, cross-cycle HTTP/WebSocket replay, current-cycle snapshots, live events, authentication, and the remaining evaluation endpoints. All 124 API tests, 25 web tests, and the web production build passed.
- [x] Reviewed the proposed full-history replay design: ball sequences already span demo cycles, but deleting a match cascades to its balls and resetting the web cursor to zero would replay all retained history; previously pruned balls require a backup to recover.
- [x] Checked the submission API contract using all 121 API tests and an isolated PostgreSQL/Redis end-to-end run. Health, matches, bearer authorization, all prediction buckets, leaderboard, chat, Ask fallback, admin simulation, and current-cycle replay worked; signup/login omit the required response token, WebSocket ball events omit top-level `seq`, and replay omits older cycles.
- [x] Activated three distinct replay candidates across slots 1-3: kept the validated manual review replay for slot 1, activated the Groq second-match replay for slot 2, and activated the separate 233-delivery replay for slot 3; rejected the demo second-match candidate because its exact delivery sequence matches slot 2 Groq after differing only in commentary. The demo was paused briefly for activation and restored to live status.
- [x] Stopped the extra assistant-started API process that held port 3000, leaving the user's watcher untouched.
- [x] Resumed the original second replay's checkpoint with its reconstructed, checksum-matching input and completed 250 Groq commentary lines and two Groq innings summaries under `api/replay-data/candidates/groq-second-match-20261227/`; the candidate remains unactivated.
- [x] Started a distinct third replay input and saved 48 of 249 Groq commentary lines in `api/replay-data/candidates/groq-matches-20261227/slot-3.checkpoint.json`; generation paused on the shared daily quota, before either innings summary.
- [x] Fixed replay fact-guard handling of non-breaking hyphens and clarified the prompt after Groq returned inaccurate scores and a three-run boundary; 17 focused replay tests pass.
- [x] Corrected the earlier misunderstanding: advancing live demo cycles and creating runtime database summaries did not generate replay candidates. The temporary 250 ms simulator was restored to the 3000 ms default.

- [x] Extended Groq configuration and round-robin pools to include `GROQ_API_KEY_3` for moderation, match AI, commentary replay workers, and replay generation; Compose, env examples, README, and project guide now document all three keys.
- [x] Staged a distinct second demo replay candidate for slot 2 with 250 deliveries and 157 unique shot-aware local commentary lines; it is separate from active slot 1 and remains unactivated while the live demo is pinned to its replay source.
- [x] Compared slot 1 and the second candidate: the first 20 delivery outcomes and shot metadata differ, and replay validation/audit confirmed 250 deliveries with no invalid facts or over-length lines.
- [x] Attempted resumable Groq commentary generation for the second candidate; the primary key hit `429`, the secondary key paused on an ungrounded delivery, and the fact guard prevented an unverified generated file from replacing the validated local candidate.
- [x] Fixed stuck replay job recovery: shortened `runReplayJobTick` Redis lease from 1 hour to 5 minutes, released the Redis lock on job failure so retries proceed, and triggered an immediate worker tick when Redis connects.
- [x] Locked predictions for the currently active over on both backend and frontend: `submitPrediction` (`api/src/services/predictionService.js`) now checks `over: { gte: over }` and blocks premature second-innings picks before the first-innings final over starts, `Dashboard.jsx` immediately advances `openOver` when a `ball` WebSocket event arrives, and `PredictionPanel.jsx` disables bucket buttons if balls or over progress show the target over has started.
- [x] Added a `Playing XI` button to both the `Batting` and `Bowling` scorecard cards in `web/src/components/Dashboard.jsx` that opens a single `PlayingXIModal` (`web/src/components/PlayingXIModal.jsx`) displaying both teams' Playing XI sorted by batting order, with player roles (`Batter`, `Bowler`, `All-rounder`, `Wicketkeeper`) and captain/keeper badges; added unit tests in `web/src/components/Dashboard.test.jsx`.
- [x] Redesigned the Ask the match input composer and Match AI card accents in `web/src/components/MatchAI.jsx` and `web/src/index.css` into a unified `12px`-radius `#FAF8F4`/`#FFFFFF` input bar with `#073D36` focus and primary submit styling, `#E7E3DA` borders, and fixed the `.ai-input-row button` specificity conflict that caused `.voice-mic` to overlap the input.
- [x] Updated `replayWorker.js` (`ensureSlotInputFile` + `api/src/simulator/sampleMatch.js`) to generate distinct, resumable match deliveries per job run and slot instead of reusing `sample-match.json`, and cancelled the pending replay job.
- [x] Rotated `demo` and scheduled matches across only the currently activated replay slots (`listAvailableReplaySlots`), and persisted job-level `lastError` / `lastAttemptAt` in `runReplayJobTick` for display in `AdminPanel`.
- [x] Added replay generation job progress reporting (`listReplayJobsWithProgress` + `/api/admin/status` worker state) and live progress bars, per-slot status/ball/summary counts, worker opt-in notice, and 5s auto-refresh in `AdminPanel`; added API and web tests.
- [x] Fixed `generateSummary` numeric guardrail in `api/src/services/aiService.js` to include `bestPartnership.runs` and `bestPartnership.balls` from `storyFacts`, preventing valid innings summary stands from being rejected; added a regression test in `api/test/ai.test.js`.
- [x] Completed the final end-to-end demo check on cycle 147: created and authenticated a fan account, received live WebSocket ball sequence 23527, submitted and persisted the innings 2 over 7 `6-10` prediction, posted and found the `Final demo check` chat message in cycle history, and received the grounded Match AI answer `Chennai Comets are 63/1 from 5.4 overs.`
- [x] Fixed the unauthenticated `/admin` route crash by guarding the database-backed admin check when `user` is null; added a focused route regression test.
- [x] Reran the full API test suite (18 files, 121 tests), web test suite (5 files, 21 tests), and web production build; all passed with no release-blocking failures.
- [x] Reduced the remaining roadmap to a final verification and demo check; deferred nonessential follow-up work so the project has a clear finish line.
- [x] Added the Phase 10 evaluation API contract suite: health, auth, matches and replay, predictions, chat, Match AI, push, and admin replay routes are covered with mounted-status assertions; all 121 API tests pass.
- [x] Completed Phase 10: documented the architecture, one-command Docker stack, core API contract, environment variables, demo credential setup, measured the 50-client WebSocket benchmark on the two-instance Compose stack, and added a two-minute live demo script.
- [x] Added [ARCHITECTURE.md](../ARCHITECTURE.md) with the system diagram, request flow, Prisma data model, and scaling trade-offs.
- [x] Added README test-login, feature-status, and AI-provider usage-log sections for submission readiness.
- [x] Verified the GitHub repository is public, the live HTTPS deployment responds, likely-secret patterns are absent from the current tree and reachable history, and the full API and web suites pass.
- [x] Measured the latest 50-client benchmark with 0 initial missing receivers, 0 reconnect missing receivers, p50 130 ms, p95 137 ms, p99 203 ms, and max 203 ms; results are recorded in `docs/BENCHMARKS.md`.
- [x] Expanded replay review with a local staged-candidate audit: it reports validated delivery and commentary counts, line uniqueness, repetition, average length, and over-length lines without provider calls or slot activation; verified against the 255-delivery reviewed candidate.
- [x] Added safe replay immutable-object pruning after candidate activation: preserve active slot objects and every database match reference, remove only unreferenced objects, and return pruning counts from the admin activation response.
- [x] Updated replay generation to keep 24-delivery batches within each innings, create two fact-guarded team-neutral innings summaries as a sidecar, resume unfinished work, and close its Redis quota connection. Focused AI and replay tests pass.
- [x] Normalized hyphenated replay event notation in the fact guard (including `no-ball` and `run-out`) after a valid no-ball line was rejected; added regression coverage.
- [x] Generated the reviewed sample as an unactivated 255-delivery replay candidate using innings-local batches and two summary requests; replay validation passed and replay slot 1 remains empty.
- [x] Assessed generated commentary: all 255 lines are present and passed the delivery fact guard; 250 are unique, with 5 repeated instances and an average length of 5.8 words.
- [x] Tightened summary grounding to reject unsupported performance claims, regenerated both innings summaries, and verified their supplied score, wicket, over, extra, and boundary facts.
- [x] Implemented safe demo-cycle pruning after reset: retained the current cycle and previous four, removed older balls, predictions, cycle-scoped chat, and innings summaries, and preserved unscoped legacy chat.
- [x] Added checksum-verified replay candidate activation: admin-only API/UI controls list validated candidates, copy immutable objects, and replace one slot while rejecting changes during live matches.
- [x] Added Redis-coordinated replay worker ticks for due one-time, daily, and weekly jobs, with explicit live-Groq opt-ins, unactivated candidate output, and one-time completion state. Worker and recurrence behavior are covered by focused mocks.
- [x] Added replay schedule recurrence helpers and IST first-run controls for one-time, daily, and weekly generation jobs; next-run calculation is tested and jobs still make no provider calls or slot changes.
- [x] Increased replay commentary batch size from 12 to 24 deliveries (with 1536 max completion tokens), added recent completed commentary lines plus per-delivery match context (over, phase, innings score, target/runs needed) to batch prompts, and whitelisted those supplied context numbers in the replay fact guard.
- [x] Refined replay job controls with compact touch-friendly slot checkboxes and fixed new replay job schedules to IST, including time entry and display independent of the browser timezone.
- [x] Added the approved replay job staging slice: admin-only API and UI controls persist one-time, daily, or weekly replay-generation manifests for slots 1-5 on the shared replay volume, with cancellation and no provider calls or slot activation.
- [x] Consolidated the agreed replay continuation requirements and marked the older master plan and commentary decisions as historical.
- [x] Added two-key Groq round-robin across moderation and match AI, with Redis-shared per-key UTC-day request reservations (default 90), `429` key cooldown, fail-closed quota tracking, and env/Compose/README documentation.
- [x] Verified the configured Gemini Decisions key with 20 live moderation scores: all 10 clean samples were below 0.04; 8/10 labeled abusive samples were at or above 0.7 (two borderline/misaligned examples need stronger evaluation).
- [x] Added Gemini Decisions API chat scoring (`gemini-decision-2`, `v1beta`, `>= 0.7` returns `422`), local-first filtering, Groq fallback, env configuration, and a 20-sample score runner; focused chat tests pass.
- [x] Generated one local replay example with template commentary and verified the revised AI prompt contracts; preserved replay shot metadata and corrected run-out hat-trick facts.
- [x] Applied the replay cursor and shot-field migrations to the local database after verification on disposable PostgreSQL; the local match endpoint responds successfully.
- [x] Upgraded TV-style ball commentary and innings-summary prompts; computed delivery facts only through the current ball, passed recent lines and simulator shot metadata, and limited stored summaries to completed innings.
- [x] Mapped all four LLM prompt paths: chat moderation in `api/src/services/moderationService.js`, and Ask answers, ball commentary, and innings summaries in `api/src/services/aiService.js`.
- [x] Added checksum-pinned replay reading and transactional per-ball replay cursors, with legacy simulator fallback and no live per-ball Groq calls.
- [x] Removed the live commentary switch and set the default simulator interval to 3 seconds.
- [x] Restored an always-visible overs action and replaced over numbers with responsive delivery cards; unified overs and commentary in an innings-selectable Full match brief.
- [x] Removed live viewer counts and the duplicate live connection pill; made the over strip horizontally scrollable and show every delivery in each displayed over, including a partially filled current over.
- [x] Added completed-match home cards with each innings' score/wickets and a winner-plus-margin result line.
- [x] Replaced ball chips in the match-page over strip with a viewport-sized row of over numbers and a “See all overs” modal; added a matching full-match commentary modal and kept live AI commentary updates in its full history.
- [x] Updated live and completed scorecards plus match directory scores to use 1-based over labels (`Over 16*` live, `Over 19` completed) instead of decimal overs below the score.
- [x] Hid over labels for teams that have not started batting and kept `Over 1*` only for the active batting side.

- [x] Replaced manual path/history handling with React Router routes for authentication, the match directory, match centres, and the admin portal; extracted the match directory into a focused component.
- [x] Refreshed the home match directory with responsive, score-first fixture cards and removed the match selector from match pages.
- [x] Added refresh-safe frontend match routes at `/matches/:id`, with browser back/forward navigation and a return path to the match directory.

- [x] Added admin scheduling and per-ID controls for matches using existing teams; scheduled fixtures start automatically when the simulator is enabled.
- [x] Added a home match directory, retained completed fixtures, and rotated the persistent demo through all 30 ordered pairings while exposing only the latest cycle.
- [x] Made seed reruns preserve existing demo state and historical matches, and verified scheduling and rotation against disposable PostgreSQL.
- [x] Added the Krikbuzz Live UI polish pass: warm page and card tokens, mobile bottom tabs, desktop split columns, and one floating chat instance.
- [x] Restricted AI ball commentary controls to authenticated admins while keeping template commentary available as fallback.
- [x] Fixed the mobile match navigation so Live, Prediction, and Ask the Match remain visible and the top bar stays deep green.
- [x] Standardized mobile top and bottom navigation colors with deep green chrome, white labels, and amber active icons.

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
- [x] Added an admin-only match operations portal with status, start/pause, and manual delivery controls.
- [x] Promoted the existing local account to admin, enabled the simulator on one API instance, and verified that the live demo score advances automatically.
- [x] Enabled trusted-LAN device testing through Vite's same-origin API and WebSocket proxies.
- [x] Simplified the match centre, put ball-by-ball updates ahead of scorecards, and moved account details into the navbar profile menu.
- [x] Completed Phase 4: over predictions, automatic scoring, and a live fan leaderboard.
- [x] Completed Phase 5: live fan chat, a Redis rate limit, and two-layer moderation.
- [x] Scoped chat, picks, and leaderboard to each demo-match cycle while retaining older records.
- [x] Completed Phase 6: grounded AI match fact sheets, numeric guardrails, async ball commentary, and innings summaries.
- [x] Added the match AI frontend with questions, innings recaps, and live commentary updates.
- [x] Fixed Groq JSON-mode requests and made live commentary visible in the Match AI view.
- [x] Completed Phase 7: added WebSocket connection/catch-up state, exponential reconnect backoff, cursor replay, and realtime event deduplication.
- [x] Added mobile-first match UX improvements: sticky live score, viewer/connection pill, over strip, loading skeletons, retry actions, visible focus rings, live score regions, and a fixed bottom view navigation.
- [x] Verified the frontend production build and all 51 API tests.
- [x] Prepared Phase 8: added two API replicas, migration/seed startup, healthchecks, Nginx REST/WebSocket load balancing, cloud configuration, and smoke tests.
- [x] Verified a fresh isolated Compose stack, matching ball and chat events on both replicas, a replica restart, and cloud preflight/migration on a disposable database.
- [x] Passed 57 API tests and the frontend production build.
- [x] Added a shared per-match AI ball commentary switch, defaulting off and resetting on every match cycle; template commentary remains available.
- [x] Applied the local Prisma migration, regenerated the client, restarted the local API, and verified the current match reports AI commentary off.
- [x] Passed 59 API tests, the web build, and a phone-size toggle check with mocked authentication and setting changes.
- [x] Deployed Phase 8 to AWS EC2 (`ap-southeast-2`, `t3.small`, `i-02427c6723a65b0c9`) with Docker Compose cloud override, 2 healthy API replicas, Postgres, Redis, loopback-only Nginx container, host Nginx TLS termination (`https://3-104-220-151.sslip.io`), and SSM Parameter Store for `GROQ_API_KEY`.
- [x] Verified HTTP-to-HTTPS redirect, HSTS/CSP/CORS headers, active `certbot.timer` (89 days valid), and passing external `api/scripts/smoke-test.js` over HTTPS/WSS.
- [x] Promoted the initial production user account (`id = 1`) to `is_admin = true` in Postgres on EC2.
- [x] Added the live hosted URL (`https://3-104-220-151.sslip.io`) to `README.md` under the intro and EC2 deployment section.
- [x] Completed Phase 9: installable PWA app shell and latest-score snapshot, opt-in VAPID wicket push, and browser voice Ask the match.
- [x] Fixed API startup with `web-push` 4's native ESM exports and added a Node-native server import regression test.
- [x] Fixed the dashboard's out-of-scope `PushBell` component and added a frontend rendering regression test.
- [x] Prepared Android LAN testing with trusted local HTTPS, private VAPID keys, installable PNG icons, and a service-worker push handler.
- [x] Prepared the existing EC2 Compose configuration for Phase 9 push: shared VAPID settings, preflight validation, browser subscription shape, and service-worker cache headers.
- [x] Restricted push delivery to supported browser services and excluded local environment files from the API Docker build context.
- [x] Built both production images locally, checked Nginx configuration and the Node 20 API import, and verified cloud Compose wiring without deploying.
- [x] Passed all 76 API tests and 5 web tests; the web production build succeeds.
- [x] Redeployed Phase 9 (`f7bc240`) to EC2 (`i-02427c6723a65b0c9`) with a fresh production VAPID key pair in `/etc/krikbuzz/production.env` (`chmod 600`), passed preflight validation, applied `20261225190000_phase9_push` (`push_subscriptions`), and restarted `api-1`, `api-2`, and `web` without touching Postgres/Redis data.
- [x] Verified `api-1` and `api-2` healthy with VAPID configured, `https://3-104-220-151.sslip.io/api/push/vapid-public-key` (`200`), `/sw.js` and `/manifest.webmanifest` (`200`, `no-cache`), and passing `api/scripts/smoke-test.js` over HTTPS/WSS.
- [x] Corrected live commentary ball notation to match the scorecard's completed-over convention.
- [x] Compacted the sticky mobile scorecard and kept the Match AI question input visible above the phone keyboard.
- [x] Added one live latest-delivery summary to Predict & ranks and Ask the match, removing the larger commentary panel from the AI view.
- [x] Replaced legacy `India`/`Australia` seed teams with 6 fictional Indian T20 teams (3 men's and 3 women's squads with gender-neutral team names, 66 players total) and the `Mumbai Mariners vs Delhi Dynamos` demo match, cleaning up replaced players and legacy teams safely on rerun.
- [x] Fixed the phone chat sheet to track the visual viewport, remain above the bottom navigation, use full-width text input, and restore input focus after sending.
- [x] Constrained Match AI and Prediction tab icons to consistent 18-20px sizes across desktop and phone layouts.

## Next

- Check the updated commentary placement on a physical phone after deployment.
- Verify offline/online recovery on a physical device against the deployed app after the frontend changes are deployed.
- Keep match records when retaining their ball history; previously pruned deliveries can only be restored from a backup.
- Resume the third replay checkpoint when the Groq UTC-day allowance resets, then generate distinct fourth and fifth candidates if quota remains.
- Review generated replay candidates before activating any slots; activation remains blocked while a match is live.
- Optional follow-ups are quota tests and replay evaluation.

## Replay continuation handoff

The current sample, `api/samples/sample-match.json`, is a single unactivated,
team-independent match with template commentary, not Groq output. Playback pins
a checksum and advances a database cursor with each ball. Phase 1 adds a separate
commentary generator and does not modify or activate the existing sample.

### Phase 1 complete: sample audit and resumable commentary batches

- Sample audit: innings 1 has 128 deliveries, 276 runs, 6 wickets and 8 extras;
  innings 2 has 127 deliveries, 220 runs, 9 wickets and 8 extras. Outcomes are
  weighted toward singles (34/38), dots (20/24), fours (25/16), and sixes
  (14/9); the innings totals are 13.80 and 11.00 runs per over respectively.
  Commentary is repetitive template text, while shot metadata remains
  team-independent. Both sample totals are unusually high for a T20; innings
  2's nine dismissals and lower rate make it the more pressure-heavy sample for
  evaluating line variety and restraint. Keep this generator's job limited to
  commentary; tune delivery scoring separately if future samples should be more
  representative.
- Added a team-neutral 24-ball batch prompt and strict indexed response,
  length, delivery outcome, numeric, and replay-completion guards.
- Added atomic file checkpoints, pause-on-provider/quota/validation failure,
  resume of unfinished batches, a Redis-coordinated 15-second cross-worker
  attempt gate, a worker job lock, and the existing shared per-key daily quota
  pool. The output path is separate and never activates a replay slot.
- Added mocked tests for batch bounds, resumability, invalid output, and
  cross-worker spacing. No Groq request, database operation, deployment, or
  replay activation was performed.

### Decisions (Phase 1)

- Reuse the audited sample's facts and preserve its score distribution; only
  commentary is generated, keeping the job repeatable and team-neutral.
- Persist one checkpoint per input/output job and serialize workers with Redis;
  this prevents checkpoint races while retaining the existing shared quota pool.
- Keep activation and scheduling out of this phase so generated commentary can
  be reviewed before it becomes playback data.

1. [x] Complete admin-only generation controls for any subset of five replay slots,
   including one-time, daily, and weekly schedules in IST.
   Persist jobs and coordinate workers across replicas. Stage and validate each
   replacement before activation. Use the shared persistent replay volume.
   Candidate activation and unreferenced-object pruning are implemented.
2. [x] Keep detailed demo-cycle data for the current cycle and previous four; safely
   prune older balls, predictions, and cycle-scoped chat while keeping unscoped
   legacy chat intact. Scheduled matches remain single-cycle. Preserve Ask AI
   grounding in current-cycle, already-emitted match data.
Worker exclusion, activation during live matches, replay sequencing, and safe
pruning have focused tests. Additional quota tests are optional follow-up work.

## Decisions log

- Back up the old production database before the requested replacement and rotate the session secret; this preserves recovery and prevents old tokens from matching imported users.
- Share one latest-commentary card across match views instead of duplicating it; this keeps live updates consistent.
- Keep the last match snapshot visible until its replacement arrives; a genuine cycle change still resets cycle-scoped panels to avoid mixing match data.
- Use connection and lifecycle effects rather than memoization for recovery; memoization cannot prevent a view from unmounting.
- Retain ball records across demo resets and replay by match-wide sequence while rendering only the current cycle; this preserves reconnect history without mixing scorecards.
- Preserve the existing HttpOnly cookie while returning the same JWT in the auth response; this meets bearer-client requirements without breaking the web session.
- Kept the contract check read-only against the existing match and used disposable services for writes; no application behavior was changed during the audit.
- Keep Groq-generated replay candidates separate from the local template candidate and active slots, so neither is overwritten before review.
- Verified all 113 API tests, 18 web tests, and the Vite production build without code changes; no release-blocking issues found.
- Use the existing tests, build, and one core demo check as the finish line; defer further improvements unless they block release.
- Use a local replay candidate audit command for review expansion; it reports structural and commentary variety metrics only and never activates slots or calls providers.
- Preserve replay immutable objects referenced by any match or active slot during pruning; only remove unreferenced objects after activation, keeping the safety boundary independent of live status.
- Further replay evaluation is optional; keep slot 1 unchanged until separate activation approval.
- Keep the 24-delivery request limit but reset batches at innings boundaries; save each generated innings summary separately so the validated replay candidate schema stays unchanged.
- Use `Asia/Kolkata` for new replay jobs and display their times as IST, so scheduling is consistent across admin devices; retain the original timezone on existing job manifests.

The entries below are historical. Later changes described above supersede
earlier decisions about live AI commentary and its switch.

- Keep the replay handoff in this file and label older plans as historical so a
  future session does not confuse superseded live-commentary behavior with the
  intended prerecorded replay.
- Use a conservative configurable per-key daily reservation cap in Redis, shared by both API replicas, because provider RPD varies by account/model and client-side round robin alone cannot prevent quota overruns.
- Treat Groq `429` as exhausted for the UTC day; this may pause a key early for non-RPD rate limits, favoring quota safety over maximum throughput.

- Keep the sample unactivated and use local template commentary so it can be reviewed without changing a running match or making external requests.
- Compute commentary stats and event flags from the current cycle through the current delivery, and keep shot metadata with the ball so prompts can safely mention shot details.
- Store TV-style summaries only after an innings has ended; derive their scorecard, partnership, wickets, and over context in code.
- Pin each match to its replay source until completion so replacing files cannot change an active match; use the existing simulator when no source is available.
- Keep the latest full over cards in a width-aware strip and always expose the shared match brief, so viewers can inspect either innings and switch between overs and commentary at any time.
- Keep the match status pill as the sole live indicator during a healthy connection; retain connection pills only for catch-up or reconnect states, and preserve every delivery chip in displayed overs.
- Include both innings' scorecards in match-directory API results so completed fixtures can show full scores without extra per-card requests.
- Keep match-page over numbers compact and viewport-responsive, with full delivery details and complete commentary available in one consistent, scrollable modal pattern.

- Use React Router for the Vite frontend's explicit routes instead of migrating frameworks; this adds refresh-safe pages without a Next.js conversion.
- Keep match selection on the home directory and use the explicit “All matches” return link inside a match, avoiding a redundant dropdown in the match header.
- Give each match a frontend `/matches/:id` URL and keep `/` as the match directory, so refreshes and shared links reopen the selected match without API changes.

- Keep one stable `demo` ID and rotate team order across cycles; preserve earlier cycle records without showing them in match replay.
- Store scheduled start times in UTC and display/edit them in the admin's local timezone; paused matches require an explicit resume.
- Use one warm, restrained UI theme: `#F5F3EE` page, `#FFFFFF` cards, `#E7E3DA` borders, `#16231D` ink, `#5F6B64` muted text, deep green as the primary brand, and amber only for live/highlight states.
- Admin-only AI commentary toggle: fans have no toggle; admins use a compact switch and the server enforces `is_admin`.
- AI commentary defaults on only when explicitly configured; otherwise template commentary remains the reliable fallback.
- Fictional team rename and cleanup run through `api/prisma/seed.js`, with reruns idempotent and legacy team/player references removed safely.

- Display commentary in standard cricket ball notation while retaining 1-based over numbers internally for scoring and predictions.
- Compact the mobile scorecard to scores only and temporarily disable sticky controls while typing a Match AI question.
- Keep commentary compact outside the Live view: show only the latest delivery and replace it as each ball arrives.
- Seed 6 fictional Indian franchise teams (`MM`, `DD`, `BB`, `CC`, `KF`, `JJ`) with 11 fictional players each for competition safety, migrating away from legacy `IND`/`AUS` rows inside one transaction while bumping the demo cycle so existing users, chat, and predictions stay archived cleanly. `CC`, `KF`, and `JJ` carry women's squads with gender-neutral team names; unreferenced players dropped from a seeded roster are pruned automatically on rerun.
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
- The admin portal is client-routed at `/admin`, while every admin API control independently enforces the database-backed role.
- Phase 3 uses `/ws` with `matchId` and `since` cursors, Redis Pub/Sub, replay catch-up, heartbeat, presence, and slow-client backpressure.
- Redis owns cross-instance match event fan-out and hot match-detail caching; match cache entries expire after 5 seconds and invalidate after deliveries.
- The demo simulator uses a Redis distributed lock so only one API replica advances the match.
- Proxy LAN browser traffic through Vite on the same origin; this avoids device-local `localhost` URLs and credentialed CORS configuration.
- Bind Compose PostgreSQL and Redis ports to loopback to avoid exposing development databases on the network.
- Cloud Compose requires explicit, preflight-validated secrets and HTTPS origin, publishes no database ports, and expects host Nginx to terminate TLS.
- Let any signed-in fan toggle shared AI ball commentary for the current cycle as requested; this saves credits by default but any fan can enable credit-consuming calls.
- Keep the mobile bottom navigation at its intended height so it does not block the commentary control.
- Run cross-replica delivery verification on a separate disposable database because the test advances the demo match.
- Keep the live feed directly below the score and account actions in the navbar so match updates remain the focus.
- Deploy to `ap-southeast-2` (Sydney) because the AWS Organization SCP (`p-2k3181rf`) explicitly denies `ap-south-1` (Mumbai).
- Use `t3.small` with `CpuCredits=standard`, a 25 GiB encrypted `gp3` root volume, and a 2 GiB swapfile to balance RAM headroom with predictable free-tier cost.
- Manage the EC2 instance solely through AWS Systems Manager with IMDSv2 (`HttpPutResponseHopLimit=2`) and security group ingress limited to TCP 80/443 (no SSH port 22).
- Store `GROQ_API_KEY` in SSM Parameter Store (`SecureString` `/krikbuzz/groq-api-key`) and generate Postgres/JWT secrets on the host so secrets never appear in logs or git.
- Use `3-104-220-151.sslip.io` with Certbot Let's Encrypt TLS to satisfy HTTPS cookie and preflight checks immediately without custom DNS setup.

## Phase 9 completed

- [x] Added PWA manifest, install icon, app-shell service worker, and local latest-score snapshot.
- [x] Added an offline banner that restores the latest saved match detail.
- [x] Added authenticated push subscriptions and a `push_subscriptions` Prisma migration.
- [x] Added async VAPID wicket dispatch after committed deliveries; push failures do not block ball writes or WebSocket fan-out.
- [x] Added browser microphone recognition and optional answer speech synthesis to Match AI.
- [x] Passed 59 API tests and a clean frontend production build.

## Decisions log (Phase 9)

- Cache the app shell and score snapshot separately: the service worker serves the shell offline while localStorage preserves the latest match detail.
- Keep push opt-in and browser-specific: subscriptions belong to signed-in users and expired/404 subscriptions are removed.
- Dispatch wickets after the delivery commit and fan-out, but never await push work in the ball-write request.
- Use Web Speech APIs behind feature and permission checks so text Ask the match remains the fallback.
- Import `web-push` as an ES module namespace because version 4 has named exports only.
- Run the web dashboard in a DOM-based test after match loading because a production build does not catch undefined JSX components.
- Use a private local CA and separate test ports for phone HTTPS, avoiding an external tunnel and leaving existing dev servers untouched.
- Keep VAPID optional for existing deployments but require a complete matching key pair and contact when enabled; both API replicas use the same settings.
- Accept only known browser push-service hosts so signed-in users cannot direct wicket delivery to arbitrary servers.

## Phase 1 completed

- [x] Added `GET /api/auth/me` with database revalidation and 401 handling when an account is removed.
- [x] Added auth/roles integration coverage for signup, role tampering, duplicate email, login, invalid/expired tokens, `/me`, and admin access.
- [x] Added the initial Prisma users migration and an optional non-admin fan seed script.
- [x] Added responsive signup/login UI, token reload validation, role badge, sign-out, and authenticated Phase 2 preview cards.
- [x] Refactored the frontend into focused app, API, storage, auth-form, brand, and dashboard modules; login now accepts any non-empty password and shows clear account/password errors.
- [x] Fixed local PostgreSQL resolution by using `127.0.0.1` instead of IPv6-sensitive `localhost`.
- [x] Replaced browser token storage with an HttpOnly session cookie, credentialed CORS, logout endpoint, and React `AuthProvider` containing identity/role details only (never tokens).
- [x] Normalized frontend auth errors: 401 responses show invalid credentials, 409 responses show duplicate-account feedback, and 500 responses show internal-server feedback only.
- [x] Added a clear `EADDRINUSE` startup message when another API process already occupies the configured port.
- [x] Moved Docker PostgreSQL to host port `5433` because the local PostgreSQL service occupied `5432`, then aligned the API connection URL.
- [x] Improved the frontend with phone-first responsive auth and dashboard layouts, safe-area spacing, full-width controls, and 44px+ touch targets.

## Phase 2 completed

- [x] Added and applied the Prisma migration for teams, players, matches, squads, and balls.
- [x] Seeded India and Australia, 22 players, both playing XIs, and the demo match with an idempotent seed.
- [x] Implemented pure scorecard aggregation for innings totals, extras, batter/bowler figures, fall of wickets, partnerships, strike changes, overs, and run rates.
- [x] Added serializable transactional ball recording, legal-ball/innings/chase resolution, batter replacement, and bowler rotation.
- [x] Added a phase-aware demo simulator with a non-overlapping interval runner and single-instance `RUN_SIMULATOR` control.
- [x] Added match list/detail, full innings scorecards, validated match-wide `?since=` replay, and admin-only delivery overrides.
- [x] Replaced the Phase 1 preview dashboard with a responsive live match centre and 2.5-second score refresh.
- [x] Added domain, simulator, and API contract tests; verified migration, repeatable seed, and live database-backed endpoints.
- [x] Added scheduled/live/paused match controls, server-side admin status APIs, and an admin-only portal entry point.

## Decisions log (Phase 2)

- Match feed `since` is a match-wide monotonic sequence cursor; cycles remain represented on each ball so replay can cross demo resets.
- Scorecard is a pure aggregation helper over persisted delivery records; no database reads or writes occur in the domain module.
- `RUN_SIMULATOR` defaults to off and must be enabled on one API instance only, preventing duplicate demo deliveries without pulling Phase 3 Redis coordination forward.
- The dashboard polls every 2.5 seconds until Phase 3 replaces polling with WebSockets, keeping Phase 2 deployable as a standalone feature.

## Phase 3 completed

- [x] Added `ws` and `ioredis` realtime infrastructure with a Redis Pub/Sub bus and isolated-test fallback.
- [x] Added WebSocket rooms, `match_reset`, ball fan-out, presence, heartbeat/pong, replay catch-up, deduplication, and buffered-client backpressure.
- [x] Added Redis hot-read caching for match details with invalidation on each delivery and match reset.
- [x] Replaced frontend 2.5-second match polling with a reconnecting WebSocket stream and cursor-based replay.
- [x] Added a distributed Redis lock for the demo simulator across API replicas.
- [x] Added API/Web Dockerfiles, Nginx proxying for `/api` and `/ws`, and Docker Compose API/Web services.
- [x] Added and passed the 50-client WebSocket load/reconnect benchmark.

## Decisions log (Phase 3)

- WebSocket delivery uses the existing match-wide monotonic `seq` cursor; reconnect replay catches the database before draining live events.
- A slow socket is closed with a backpressure code instead of allowing buffered output to stall other rooms.
- Redis cache entries are short-lived (5 seconds) and are invalidated after every delivery or cycle reset.

## Phase 4 completed

- [x] Added the `predictions` table and migration, with one pick per fan, match, cycle, innings, and over.
- [x] Added pure scoring, locking, and ranking rules, plus the submit, own-picks, and leaderboard endpoints.
- [x] Added automatic over scoring and a `leaderboard` WebSocket event.
- [x] Added the phone-first "Predict & ranks" view in the match centre.
- [x] Fixed duplicate WebSocket delivery: each instance was receiving its own Redis messages a second time.
- [x] Fixed migration order so an empty database migrates cleanly.

## Decisions log (Phase 4)

- Scoring runs after the ball commits, not inside its transaction, so fan traffic cannot abort a ball write; it is idempotent and catches up if a run is missed.
- An over cut short by the innings ending scores the runs it had; an over never bowled is void, so no pick stays pending.
- The leaderboard shows only the current match cycle, so each new demo match starts with a fresh board.
- A demo restart takes its own simulator tick so fans can predict the first over of the new cycle.
- `actual_runs` is stored on each prediction so results can be shown without rereading the ball log.

## Phase 5 completed

- [x] Added the `chat_messages` table and migration.
- [x] Added chat history and posting endpoints, with `chat` events fanned out to viewers across API replicas.
- [x] Added a Redis sliding-window limit of 5 messages per 10 seconds per fan (`429` with `Retry-After`).
- [x] Added a local moderation filter and an optional Groq classifier (`422`, never stored).
- [x] Added Gemini Decisions API scoring for chat moderation with a 0.7 block threshold, preserving the local-first filter and Groq fallback; added a 20-sample live score-check script.
- [x] Added the floating "Chat" widget with a live score header, unread badge, instant sending with retry, and a cooldown countdown.
- [x] Verified Groq moderation against the real API (about 0.4-0.6 s per message).
- [x] Fixed API shutdown hanging while a WebSocket was open, which stopped `node --watch` from restarting.
- [x] Added cycle-scoped chat and predictions, reset/reconnect refresh, and stale-send protection.

## Decisions log (Phase 5)

- Chat floats over the match centre instead of being a tab, so fans can follow the score and predict while chatting.
- Every abusive message gets the same "Inappropriate language" reason, because model-written labels such as "hate" or "personal" were often wrong.
- The local Hindi/Hinglish list is the main guard, since the Groq quota is too small to check every message.
- Messages show before moderation finishes and are marked if rejected, so chat does not feel slow.
- Use `obscenity` for the local filter because it handles leetspeak and repeated letters; cricket words such as "Cummins" and "hooker" are exempted, and Hindi abuse and threats are added.
- The rate limit is checked before moderation, so rejected messages count too and floods cannot run up LLM calls.
- The limiter falls back to per-process memory if Redis is unavailable, so chat stays limited.
- Use `openai/gpt-oss-20b` for moderation because Groq retired the Llama 8B model for free and developer tiers in August 2026.
- Use `gemini-decision-2` through `ai.decisions.create` on `v1beta` for primary chat classification; block scores at 0.7 and fall back to Groq if the Gemini call fails.
- Clients reload chat history after each WebSocket subscribe, so reconnecting fans do not miss messages.
- Archive legacy chat with an unknown cycle instead of guessing its match; keep older predictions and messages in the database.
- Keep chat open across a match reset but clear its previous-cycle contents, so fans can continue following the match.

## Phase 6 completed

- [x] Added the `innings_summaries` Prisma table and migration.
- [x] Added deterministic fact-sheet building for the current match cycle.
- [x] Added `/api/matches/:id/ask` with scope checks, grounded synthesis, fallback answers, and numeric claim verification.
- [x] Added async, concurrency-limited ball commentary generation with persisted fallback templates and WebSocket events.
- [x] Added persisted innings summaries with exactly three highlights and `/api/matches/:id/summaries`.
- [x] Added grounded-AI unit and API contract tests for off-topic questions, top-scorer facts, hallucinated numbers, and summary lookup.
- [x] Added a mobile-first Match AI view with example questions, answer and error states, and current-cycle innings recaps.
- [x] Connected commentary and innings-summary WebSocket events to the match centre, with recap reload after reconnect.
- [x] Fixed provider JSON requests and commentary response shape; commentary now uses delivery-time facts and refreshes the match cache.

## Decisions log (Phase 6)

- Keep AI answers behind a deterministic fact sheet derived from persisted deliveries and the current match cycle.
- Refuse off-topic or future/history questions before calling the LLM.
- Reject synthesized answers containing numeric values absent from the fact sheet.
- Use Groq behind the existing swappable LLM client; no-key and test runs use templates or deterministic mock behavior.
- Generate ball commentary and innings summaries asynchronously so ball writes and fan traffic are never blocked.
- Keep AI questions and recaps in a dedicated match view, so fans can find them without disrupting the scorecard.
- Show the latest commentary in Match AI as well as the Live feed, so it is discoverable alongside the other AI features.

## Decisions log (Phase 7)

- Reconnect sockets use the latest exact ball sequence, bounded exponential backoff, and capped event deduplication so replay and live events converge without duplicates.
- The match shell shows connection and catch-up state explicitly, with `aria-live` score/wicket regions and visible keyboard focus for broadcast-grade accessibility.
- Mobile navigation is fixed at the bottom while the live score stays sticky, keeping match state visible and primary views reachable at thumb distance.

