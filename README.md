# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre for live scoreboards,
ball-by-ball updates, predictions, leaderboards, fan chat, and match AI.

**Live demo:** https://3-104-220-151.sslip.io (hosted on AWS EC2, `ap-southeast-2`, with HTTPS/WSS)

## Architecture

```mermaid
flowchart LR
    Client["Web / PWA<br/>HTTP + WebSocket"] --> Nginx["Nginx"]
    Nginx --> API1["API 1<br/>Express + WS"]
    Nginx --> API2["API 2<br/>Express + WS"]
    API1 <--> PG["PostgreSQL + Prisma"]
    API2 <--> PG
    API1 <--> Redis["Redis<br/>Pub/Sub, cache, locks, limits"]
    API2 <--> Redis
    Simulator["Single Redis-coordinated<br/>ball simulator"] --> PG
    Simulator --> Redis
    API1 --> AI["Grounded Match AI"]
    API2 --> AI
    AI --> Groq["Groq / Gemini"]
```

## One-command local production-like stack

```bash
docker compose --profile prod up --build -d
```

Open `http://localhost:8080`. The stack starts PostgreSQL, Redis, one migration
and seed job, two API replicas, and Nginx. Only `api-1` runs the simulator.
Stop and remove local containers and volumes with:

```bash
docker compose --profile prod down -v
```

Demo credentials are not hard-coded. To seed a local fan account, set
`DEMO_USER_EMAIL` and `DEMO_USER_PASSWORD` in `api/.env` and run
`npm run db:seed` in `api/`. Admin access is granted only through the database
`users.is_admin` column; never use an email or role from environment variables
to grant admin access.

### Test logins

| Environment | Account | Password | Purpose |
| --- | --- | --- | --- |
| Public live demo | Create a fan account through `/auth/signup` | Choose a private password | Fan chat, predictions, leaderboard, Match AI |
| Local Docker stack | Set `DEMO_USER_EMAIL` and `DEMO_USER_PASSWORD` before seeding | Values supplied by the local developer | Repeatable local fan testing |
| Local deterministic test fan | Set the seed account to `fan@example.com` and `change-me-locally` | `change-me-locally` | Local-only test account; never seed these values into public production |
| Admin | Use a database-backed account with `is_admin=true` | Existing account password | `/admin`, match controls, replay activation, and push testing |

The public demo does not publish an admin password. Admin status is never
controlled by an email allowlist or signup role field.

### Feature status

| Feature | Status |
| --- | --- |
| Authentication, fan/admin roles, profiles | Complete |
| Ball simulator, scorecards, match directory, replay | Complete |
| WebSocket live updates and reconnect catch-up | Complete |
| Docker Compose, two API replicas, Redis Pub/Sub, Nginx | Complete |
| AWS EC2 HTTPS/WSS deployment | Complete |
| Predictions and live leaderboard | Complete |
| Cycle-scoped fan chat and moderation | Complete |
| Grounded Match AI, recaps, and template fallback | Complete |
| Offline PWA scorecard | Complete |
| Opt-in VAPID wicket push | Complete |
| Browser voice Ask the match | Complete |
| Admin replay staging, audit, activation controls | Complete |
| Replay provider generation | Complete with explicit opt-in and quota controls |

### AI usage log

- Primary chat moderation: Gemini Decisions API (`gemini-decision-2`, API
  version `v1beta`) with a `0.7` block threshold.
- Moderation fallback: Groq round-robin across up to three configured keys.
- Match AI answers and innings summaries: Groq-compatible chat completions
  behind the deterministic fact sheet and numeric claim verifier.
- Local reliability: the local profanity filter remains available, and provider
  failures fail open for chat without allowing AI to invent match statistics.
- Replay generation: offline admin-staged CLI and worker jobs, using at most
  24 deliveries per batch, only after explicit live-provider opt-in.
- Live per-ball Groq commentary is disabled; replay/legacy template commentary
  remains the fallback.
- Quota: Redis reserves up to `GROQ_DAILY_REQUEST_LIMIT` requests per key per
  UTC day and coordinates providers across API replicas.

### Core API contract

| Area | Endpoints |
| --- | --- |
| Health and auth | `GET /api/health`, `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me` |
| Matches and replay | `GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=<seq>`, `POST /api/matches/:id/simulate` |
| Predictions | `POST /api/matches/:id/predictions`, `GET /api/matches/:id/predictions/me`, `GET /api/matches/:id/leaderboard` |
| Chat | `GET /api/matches/:id/chat`, `POST /api/matches/:id/chat` |
| Match AI | `POST /api/matches/:id/ask`, `GET /api/matches/:id/summaries` |
| Push | `GET /api/push/vapid-public-key`, `POST /api/push/subscriptions`, `DELETE /api/push/subscriptions` |
| Admin | `GET /api/admin/status`, `GET /api/admin/teams`, `POST /api/admin/matches`, replay job and candidate routes under `/api/admin/replay` |
| WebSocket | `ws://host/ws?matchId=<id>&since=<seq>`; `ball`, `chat`, `leaderboard`, `commentary`, `innings_summary`, and `match_reset` events |

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL Prisma connection string |
| `REDIS_URL` | Redis Pub/Sub, cache, locks, and limits |
| `JWT_SECRET` | Session and bearer-token signing secret |
| `CORS_ORIGIN` | Exact browser origin allowed for credentialed API requests |
| `RUN_SIMULATOR`, `SIMULATOR_INTERVAL_MS` | Enable the single worker and set the 250-3000 ms delivery interval |
| `GEMINI_API_KEY`, `GROQ_API_KEY`/`GROQ_API_KEY_2`/`GROQ_API_KEY_3` | Optional chat moderation and Match AI providers |
| `GROQ_DAILY_REQUEST_LIMIT` | Redis-shared conservative per-key UTC-day reservation cap |
| `GROQ_MODERATION_MODEL`, `GROQ_COMMENTARY_MODEL`, `GROQ_ANSWER_MODEL` | Optional provider model overrides |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional browser push configuration |
| `REPLAY_DIR`, `REPLAY_WORKER_ENABLED`, `REPLAY_ALLOW_LIVE_GROQ` | Replay storage and explicit live worker opt-ins |
| `DEMO_USER_EMAIL`, `DEMO_USER_PASSWORD` | Optional local seed fan account; never grants admin access |

See [LIVE-DEMO.md](docs/LIVE-DEMO.md) for the competition run sheet and
[BENCHMARKS.md](docs/BENCHMARKS.md) for the measured WebSocket load results.
See [ARCHITECTURE.md](ARCHITECTURE.md) for the system diagram, data model, and
scaling trade-offs.

## How to run locally

1. Copy `api/.env.example` to `api/.env`.
2. Start local infrastructure (PostgreSQL is exposed on host port `5433` to
   avoid conflicts with an existing local PostgreSQL service):
   `docker compose up -d postgres redis`
3. Install API dependencies and generate the Prisma client:
   `cd api && npm install && npm run db:generate`
4. Create/apply the local database schema and seed the demo match:
   `npm run db:migrate && npm run db:seed`
5. Start the API:
   `npm run dev`
6. In another terminal, install and start the web app:
   `cd web && npm install && npm run dev`

For browser calls from a different frontend origin, set `CORS_ORIGIN` in
`api/.env` (the example defaults to `http://localhost:5173`). Auth uses an
HttpOnly cookie, so the API enables credentialed CORS for that exact origin.

Verify the API with `curl http://localhost:3000/api/health`.
Run frontend tests with `cd web && npm test`.

## Test on devices on the same network

1. Start PostgreSQL and Redis with `docker compose up -d postgres redis`.
   Their host ports are bound to `127.0.0.1`; existing containers must be
   recreated by this command for the updated bindings to take effect.
2. Start the API with `cd api && npm run dev`.
3. Start the frontend with `cd web && npm run dev -- --host 0.0.0.0`.
4. Find the computer's LAN IP (on macOS, `ipconfig getifaddr en0`) and open
   `http://<LAN-IP>:5173` on another device on the same Wi-Fi network. The
   API health endpoint is at `http://<LAN-IP>:3000/api/health`.

The Vite development server proxies `/api` and `/ws` to the local API, so
browser requests and session cookies use the same origin. No `CORS_ORIGIN`
change is needed for this proxy. A separate browser frontend that calls port
3000 directly must instead set `CORS_ORIGIN` to its exact origin.

If devices cannot connect, check the computer's firewall and whether the Wi-Fi
network isolates clients. These development servers use unencrypted HTTP:
use them only on a trusted network, avoid real credentials, and do not expose
them to the public internet. Stop the network-facing servers when finished.

### Android install and notification testing over local HTTPS

Android requires a trusted secure context for installation and web push; the
LAN HTTP URL above is not sufficient. The following uses a private local CA,
not a public tunnel. Only use it on a trusted network.

1. Start PostgreSQL and Redis and apply the Prisma migrations. Find the Mac's
   current LAN IP with `ipconfig getifaddr en0`.
2. In `web/`, generate a local CA and server certificate for that IP:
   `sh scripts/setup-local-https.sh <LAN-IP>`. If your IP changes, run it again
   with the new IP; the existing CA is reused.
3. Transfer **only** `~/.krikbuzz-live-local-https/ca-cert.pem` to the phone
   via USB or another trusted method, naming the copy `krikbuzz-local-ca.crt`.
   In Android Settings, search for **Install a certificate**, select **CA
   certificate**, and install that file. Menu names vary by Android version.
   Never transfer the CA private key or server private key.
4. In `api/`, run `npm run push:setup` once, then `npm run dev:push`. The
   private, git-ignored VAPID keys are in `api/.env.push.local`. This API uses
   port `3001` with its automatic simulator disabled.
5. In another terminal, run `npm run dev:https` in `web/`, then open
   `https://<LAN-IP>:5174` in Android Chrome. Confirm the connection is trusted;
   do not bypass certificate warnings. Chrome's menu offers **Install app**
   or **Add to Home screen** when its install requirements are met.
6. Sign in, tap **Wicket alerts**, and allow notifications. To test delivery,
   sign in as an admin at `/admin` on this HTTPS origin and record a **Wicket**
   using manual delivery. This changes the shared local demo match. The phone
   also needs internet access to its browser's push service.

The local CA is trusted system-wide on any device where you install it. Keep
`~/.krikbuzz-live-local-https/ca-key.pem` private and remove the installed CA
from Android after testing. These settings are for development only; never use
this CA or the local VAPID keys for a public deployment.

## Phase 1 auth flow

Open `http://localhost:5173` to use the responsive signup/login UI. Signup and
login return `{ token, user }` and also set an HttpOnly session cookie; API
clients may send the token as `Authorization: Bearer <token>`. Responses with
tokens are not cacheable. The web app validates its cookie against
`GET /api/auth/me` on reload. The web client keeps only the fan's id, name,
email and the database-provided role in React Context. Signup always creates a
`fan`; admin access is controlled only by the database `users.is_admin` column.
The web app uses client-side routes for `/auth`, the match directory at `/`,
individual match centres at `/matches/:id`, and the admin portal at `/admin`.
Signed-in routes keep their requested destination through authentication, and
match links remain refresh-safe.

To create an optional local fan account from the command line, set
`DEMO_USER_EMAIL` and `DEMO_USER_PASSWORD` in `api/.env`, then run
`npm run db:seed`. The seed also creates 6 fictional Indian teams (3 men's and
3 women's squads, 11 players each, gender-neutral team names) and the Mumbai
Mariners vs Delhi Dynamos demo match; it is safe to rerun without resetting the
match score.

## Phase 2 live match centre

The authenticated home page lists live, scheduled, and completed matches by
ID. Open a match to see its scorecard, partnership, bowling figures, and recent
ball feed. Match details refresh when the WebSocket feed reports an update.

Set `RUN_SIMULATOR=true` in `api/.env` to automatically start and simulate the
demo and scheduled matches. The demo keeps the ID `demo` and rotates through
all 30 ordered pairings of the six seeded teams after each completed cycle.
Only the current cycle is shown in match details. Balls from all retained
cycles remain available for replay; balls pruned before this change cannot be
recovered without a backup. Match records must not be deleted to preserve their
balls, because the database cascades match deletions.
The default interval is 3000 ms; `SIMULATOR_INTERVAL_MS` accepts values from
250 to 3000 ms. Only enable the simulator on one API process when running
multiple instances. Redis must be available for simulator coordination.

Apply the Prisma migrations before starting the updated API, for example
`cd api && npx prisma migrate deploy`, then run `npm run db:seed` if teams or
the demo have not yet been seeded. Rerunning the seed does not reset an existing
demo or delete historical matches.

Admins can open `http://localhost:5173/admin` to schedule a match using two
existing teams, a venue, and a local start time. Each match gets a unique ID.
When the simulator is enabled, scheduled matches start automatically at or
after their start time; completed matches remain available. Admins can select,
start or pause a match. Manual delivery is available for legacy simulated
matches while the simulator is disabled or the match is paused, but is disabled
for replay matches. Paused matches stay paused until an admin resumes them.
The API enforces the admin role for every control. Player editing, user
management, and chat moderation tools are not available yet.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/matches?cursor=<id>` | Paginated match list with current scores and `nextCursor` |
| `GET /api/matches/:id` | Match details, both innings scorecards, squads, and recent balls |
| `GET /api/matches/:id/balls?since=<seq>` | All retained balls for this match after the match-wide sequence cursor, across cycles |
| `POST /api/matches/:id/simulate` | Admin-only single delivery or deterministic override |
| `GET /api/admin/status` | Admin-only simulator configuration |
| `GET /api/admin/teams` | Admin-only available teams and player counts |
| `POST /api/admin/matches` | Admin-only schedule `{ teamAId, teamBId, venue, scheduledAt }`, with an ISO 8601 start time |
| `POST /api/admin/matches/:id/start` | Admin-only start or resume |
| `POST /api/admin/matches/:id/pause` | Admin-only pause |

## Phase 3 realtime

The match centre uses `ws://localhost:3000/ws?matchId=demo&since=<seq>` locally.
The hub replay-catches missed balls from the database, then streams Redis Pub/Sub
events across API replicas. Browser reconnects reuse the latest ball sequence
to avoid gaps and duplicates. Each ball event includes top-level `type: "ball"`
and integer `seq`, plus the complete `ball` (including its `cycle`). The UI
starts from the current-cycle snapshot and does not display previous cycles.
If a requested match is missing, it opens the first available live match, or
shows an error when none is live. Match-detail reads use a short-lived Redis cache
that is invalidated after every delivery or demo-cycle reset.

Run the 50-client benchmark while the API and Redis/PostgreSQL services are running:

```bash
cd api
npm run test:ws-load
```

The benchmark verifies reconnect replay and prints min/p50/p95/p99 fan-out latency.

Docker Compose also includes two API replicas and an Nginx-served web container:

```bash
cp .env.example .env
docker compose --profile prod up --build
```

The local production-like profile runs the migration and idempotent seed service once,
then starts `api-1`, `api-2`, Redis, PostgreSQL, and Nginx. The simulator is
enabled on `api-1` only; Redis coordination prevents duplicate match advancement.
Nginx load-balances REST and WebSocket traffic across both API replicas.
The simulator starts the seeded demo automatically unless an admin pauses it.

Open `http://localhost:8080`. These local defaults are not safe for a public
deployment. See the EC2 instructions below for required secrets and TLS.

Run the deployed-stack smoke check after the containers are healthy:

```bash
cd api
npm run test:smoke
```

This checks HTTP and a WebSocket subscription. Set
`BASE_URL=https://your-domain.example` to test HTTPS and WSS.

### EC2 deployment

The current deployment is live at https://3-104-220-151.sslip.io (AWS EC2
`t3.small` in `ap-southeast-2`, HTTPS/WSS via host Nginx + Certbot). Replace
the `sslip.io` hostname with a custom domain and static IP if you need a
permanent URL.

The cloud override requires Docker Compose 2.24.4 or newer. Use a dedicated EC2
host with Docker, Compose, host Nginx, a public domain pointing at the host, and
ports 80 and 443 allowed by its security group and firewall. Restrict SSH to
trusted administrators. PostgreSQL and Redis have no published ports in the
cloud override; the web container listens only on the host's loopback interface.

1. Copy `deploy/cloud.env.example` outside the repository, for example to
   `/etc/krikbuzz/production.env`, readable only by the deploying administrator
   (`chmod 600`). Set a unique random hex database password in both database
   fields, a different long random JWT secret, and the exact HTTPS origin.
   `openssl rand -hex 32` generates a suitable value. Never commit the file.
   The password only initializes a **new** PostgreSQL volume; changing this
   setting does not rotate an existing database password.
   For wicket push, generate a separate production key pair with
   `cd api && npx web-push generate-vapid-keys` on a trusted machine, then set
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and a real `VAPID_SUBJECT` contact
   such as `mailto:admin@your-domain.example` in the protected environment
   file. Keep the pair stable across restarts and both API replicas. Leave both
   keys empty to disable push. The migration preflight rejects incomplete,
   invalid, or mismatched keys; it never prints them.
2. On the host, in the project directory, apply migrations and launch:

   ```bash
   docker compose --env-file /etc/krikbuzz/production.env \
     -f docker-compose.yml -f docker-compose.cloud.yml \
     --profile prod up --build -d
   ```

3. Configure host Nginx for your domain and proxy to `127.0.0.1:8080`.
   Before obtaining a certificate, an HTTP server block can use:

   ```nginx
   server {
     listen 80;
     server_name your-domain.example;
     location / {
       proxy_pass http://127.0.0.1:8080;
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
     }
     location /ws {
       proxy_pass http://127.0.0.1:8080;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header Host $host;
       proxy_read_timeout 75s;
     }
   }
   ```

4. Validate and reload Nginx, then obtain and install a trusted certificate
   (for example with `certbot --nginx -d your-domain.example`). Verify HTTP
   redirects to HTTPS, automatic certificate renewal, and the smoke check over
   HTTPS/WSS before sharing the site. Production cookies require HTTPS.

### Cross-replica verification

This test **changes the demo match** and creates then deletes a temporary admin
user. Run it only on a fresh, disposable database with the simulator disabled:

```bash
POSTGRES_HOST_PORT=15433 REDIS_HOST_PORT=16379 WEB_HOST_PORT=18080 \
  RUN_SIMULATOR=false docker compose -p krikbuzz-replica-test --profile prod up --build -d
docker compose -p krikbuzz-replica-test --profile prod \
  exec -e PHASE8_DISPOSABLE=1 api-1 npm run test:replicas
```

It connects directly to each API replica, sends a ball through `api-1` and a
chat message through `api-2`, and verifies both events arrive at both sockets.
It refuses to run unless the demo match is newly seeded and scheduled. The
separate project name creates separate test volumes; `docker compose -p
krikbuzz-replica-test --profile prod down -v` removes those test volumes after
you have verified they contain no data you want to keep.

## Phase 4 predictions and leaderboard

Open **Predict & ranks** in the match centre and pick how many runs the next over
will produce: `0-5`, `6-10`, or `11+`. The exact range earns 10 points, a
neighbouring range 3, and anything else 0. Each fan gets one pick per over, and
it locks when the over's first ball is recorded.

Overs are scored after the sixth legal ball. If an innings ends mid-over, the
runs scored so far count; picks for overs that were never bowled are void. Each
new demo-match cycle starts fresh: chat, picks and leaderboard show only the
current cycle. Older demo-cycle chat, picks, and summaries are pruned after five
cycles; ball records are retained.

| Endpoint | Purpose |
| --- | --- |
| `POST /api/matches/:id/predictions` | Signed-in pick `{ innings, over, bucket, cycle? }`; `409` if locked, already made, or the supplied cycle is stale |
| `GET /api/matches/:id/predictions/me` | Signed-in fan's recent picks and leaderboard position |
| `GET /api/matches/:id/leaderboard?limit=20` | Top fans (limit 1-100) |

The WebSocket feed sends a `leaderboard` event with the scored overs and the new
top 20 after picks are settled.

## Phase 5 fan chat

The round chat button stays in the bottom-right corner of the match centre. It
opens a sheet on phones and a side panel on wide screens, so fans can follow the
score and make predictions while chatting. The chat header keeps the live score
visible, and the button shows an unread count while closed. Messages appear
immediately and are marked if they could not be sent. Every viewer receives them
as a `chat` WebSocket event, across API replicas. Each fan can send
5 messages per 10 seconds; the limit is a sliding window shared through Redis.

Every message is screened by a local filter (English and Hindi/Hinglish abuse,
threats, links and floods).
Set `GEMINI_API_KEY` in `api/.env` to score messages that pass the local filter
with Gemini Decisions (`gemini-decision-2`, API version `v1beta`). A score of
`0.7` or higher returns HTTP `422`. Optionally set `GROQ_API_KEY` and
`GROQ_API_KEY_2` and optionally `GROQ_API_KEY_3` for the Groq fallback (`GROQ_MODERATION_MODEL`, default
`openai/gpt-oss-20b`), which is used
when Gemini is unset or unavailable. If both providers are unavailable, the
local filter's decision stands. Restart the API after changing `.env`; the dev
watcher does not reload it. Repeated messages reuse the earlier verdict.

To inspect the Gemini score on 10 clean and 10 abusive example messages, run
`npm run moderation:check` in `api/` after setting `GEMINI_API_KEY`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/matches/:id/chat?limit=50` | Current cycle and recent messages, oldest first (limit 1-100): `{ cycle, messages }` |
| `POST /api/matches/:id/chat` | Signed-in message `{ text, clientId?, cycle? }`, up to 280 characters; `409` for a stale cycle, `422` if rejected, `429` with `Retry-After` if too fast |

Apply pending migrations with `npm run db:migrate` in `api/`, or
`npx prisma migrate deploy` for a deployed database, then regenerate the Prisma
client and restart the API. Chat saved before cycle tracking remains in the
database but is hidden because its original cycle cannot be determined.

## Phase 6 grounded match AI

Open **Match AI** in the match centre to see the latest three commentary entries,
ask a question, or read innings recaps and their highlights. Select **View all**
for the full recent ball-by-ball feed. Recaps appear after an innings ends and
refresh when the match updates or reconnects.

The API builds match answers only from the current cycle's persisted deliveries,
scorecards, roster data and recent ball facts. It refuses off-topic, historical,
weather, salary and future-result questions. Every LLM numeric claim is checked
against the fact sheet; ungrounded numbers are replaced with a safe refusal.

Ball-by-ball template commentary is available without LLM calls. The simulator
can also read immutable replay files from `REPLAY_DIR` (default `api/replay-data`;
Compose shares a persistent volume). It pins a source for the whole match cycle
and inserts each ball only when it is emitted. Missing replay slots use the
legacy simulator; a missing commentary line uses a template. Existing matches
continue with their current simulation. Replay scheduling, worker coordination,
and reviewed slot activation are implemented, but production replay activation
and cycle archives still require the remaining approval and safety work.

For a local, team-independent example, inspect `api/samples/sample-match.json`.
It contains template commentary, not Groq output, and is not activated for
playback. To create another example without overwriting an existing file, run
`npm run replay:sample -- samples/another-match.json` in `api/`.

Replay commentary generation is implemented as a resumable offline batch job.
It sends at most 24 indexed deliveries per Groq request and keeps each innings
in its own batches. It then generates one grounded, team-neutral summary for
each innings as a separate JSON sidecar; summaries are not part of the replay
slot file. For the reviewed sample (128 and 127 deliveries), this is 6
commentary requests per innings plus 2 summary requests. Provider attempts are
spaced by 15 seconds through a Redis-coordinated gate, workers are serialized,
and requests use the shared Redis per-key daily reservation pool. By default the
CLI rotates among the configured Groq keys and can try another key after a 429.
Use `--use-secondary-groq` or `--use-tertiary-groq` to select one key explicitly.
Output, summary, and checkpoint
paths are explicit and separate from active replay slots; generation never
activates a file. The command requires an explicit `--allow-live-groq` flag and
must only be run after owner approval for live provider calls. For example,
from `api/`:

```bash
npm run replay:commentary -- samples/sample-match.json \
  samples/sample-match-commentary.json \
  samples/sample-match-commentary.checkpoint.json \
  samples/sample-match-commentary.innings-summaries.json \
  --use-secondary-groq --allow-live-groq
```

After candidates are staged, audit every validated file under `REPLAY_DIR` without
making a provider call or changing replay slots:

```bash
npm run replay:audit
```

Pass an explicit replay directory as an optional argument to audit another
shared volume or local review directory.

Scheduled replay jobs can be executed by the API worker when both
`REPLAY_WORKER_ENABLED=true` and `REPLAY_ALLOW_LIVE_GROQ=true` are set explicitly.
The worker polls every `REPLAY_WORKER_INTERVAL_MS` (default 60000), coordinates
due occurrences through Redis, and writes unactivated candidates under
`REPLAY_DIR/candidates/<job-id>/<run-time>/`. It does not activate replay slots.
Keep both opt-ins false until owner approval is granted for live provider calls.

Admin replay activation lists validated candidate files and can immutably copy
one candidate into replay slot 1-5. Activation is blocked while any match is
live, and replay slot changes do not alter an already pinned running match.

The job validates complete T20 input, exact indexed batch responses, concise
team-neutral lines, delivery-grounded dismissal/extra/boundary facts, and
summary numeric and unsupported-performance-claim guards. A provider, quota, or
validation failure pauses the checkpoint; rerunning with the same input and
checkpoint resumes only unfinished delivery batches and summaries. Put
checkpoint and output paths on the shared replay volume when coordinating
worker hosts.

The inactive live-commentary prompt uses scorecard, player, partnership,
recent-ball, and event facts computed through that delivery. Simulator
deliveries include shot type and direction when available. Innings stories use completed scorecards,
top batters and bowlers, partnerships, wickets, and over summaries; they are
stored and exposed only after the innings ends. Prompt text is in
`api/src/services/aiService.js`.

Match questions, innings summaries and optional chat moderation can still call
Groq and consume credits. Innings
summaries are generated after innings and match endings and stored in the database.
Apply the pending Prisma migration and regenerate the client before restarting
the API (`npx prisma migrate deploy && npm run db:generate` in `api/`).

Set `GROQ_API_KEY` (and optionally `GROQ_API_KEY_2` and `GROQ_API_KEY_3`) to enable LLM synthesis.
Groq calls rotate round-robin across configured keys. Redis atomically reserves
up to `GROQ_DAILY_REQUEST_LIMIT` requests per key per UTC day (default `90`),
shared by both API replicas; exhausted keys are skipped, and a Groq `429`
temporarily disables that key until the next UTC day. Set this cap below the
lowest RPD advertised for the models and accounts you use. Reservations are
conservative: failed network attempts still count toward the local cap. If
Redis is unavailable, Groq calls fail closed rather than risking a quota
overshoot. `GROQ_ANSWER_MODEL` selects the answer model, defaulting to
`openai/gpt-oss-20b`.

| Endpoint | Purpose |
| --- | --- |
| `POST /api/matches/:id/ask` | Grounded match question `{ question }`; returns `{ answer, grounded, factsUsed }` |
| `GET /api/matches/:id/summaries` | Current-cycle innings summaries and exactly three highlights |

## Phase 9 PWA, push and voice

The web app includes an installable manifest, app-shell service worker, and a
saved latest match snapshot. When network access fails, it shows an offline
banner and restores the last saved score.

Wicket alerts are opt-in through the bell control in the match navbar. Generate
VAPID keys with `cd api && npx web-push generate-vapid-keys`, then set
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` before starting the
API. Apply the push-subscription migration with `npm run db:migrate`.
Subscriptions are restricted to Google FCM, Mozilla, Apple, and Windows push
service endpoints; other or previously stored unsupported endpoints are not sent to.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/push/vapid-public-key` | Public VAPID key for browser subscription |
| `POST /api/push/subscriptions` | Signed-in browser push subscription |
| `DELETE /api/push/subscriptions` | Remove the signed-in browser subscription |

The Match AI view also supports browser Speech Recognition and optional
speech synthesis. Unsupported or permission-denied browsers keep the normal
text question flow available.

### Upgrading a database created before Phase 4

The `match_admin_controls` migration was renamed so that an empty database can be
migrated. A development database that applied the old name needs its history
updated once, before `npm run db:migrate`, or Prisma will ask to reset it:

```bash
docker compose exec postgres psql -U krikbuzz -d krikbuzz -c \
  "UPDATE _prisma_migrations SET migration_name='20261223134600_match_admin_controls' WHERE migration_name='20261223084402_match_admin_controls'"
```

