# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre for live scoreboards,
ball-by-ball updates, predictions, leaderboards, fan chat, and match AI.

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

## Phase 1 auth flow

Open `http://localhost:5173` to use the responsive signup/login UI. The API
stores the JWT in an HttpOnly cookie and validates it against
`GET /api/auth/me` on reload. The web client keeps only the fan's name and
email and the database-provided role in React Context. Signup always creates a
`fan`; admin access is controlled only by the database `users.is_admin` column.

To create an optional local fan account from the command line, set
`DEMO_USER_EMAIL` and `DEMO_USER_PASSWORD` in `api/.env`, then run
`npm run db:seed`. The seed also creates the India-Australia demo match and
both 11-player squads; it is safe to rerun without resetting the match score.

## Phase 2 live match centre

The authenticated dashboard loads the demo match, scorecard, current
partnership, bowling figures, and recent ball feed. It refreshes match details
when the WebSocket feed reports an update.

Set `RUN_SIMULATOR=true` in `api/.env` to automatically simulate the demo match.
The default interval is 2500 ms; `SIMULATOR_INTERVAL_MS` accepts values from
250 to 3000 ms. Only enable the simulator on one API process when running
multiple instances.

Admins can open `http://localhost:5173/admin` to view the match state, start or
pause it, and manually add a delivery while the simulator is disabled or paused.
The API still enforces the admin role for every control. Match/player editing,
user management, predictions, chat, and AI tools are not part of this phase.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/matches` | Match list with the current live score |
| `GET /api/matches/:id` | Match details, both innings scorecards, squads, and recent balls |
| `GET /api/matches/:id/balls?since=<seq>` | Ascending ball replay after the match-wide sequence cursor |
| `POST /api/matches/:id/simulate` | Admin-only single delivery or deterministic override |
| `GET /api/admin/status` | Admin-only simulator configuration |
| `POST /api/admin/matches/:id/start` | Admin-only start or resume |
| `POST /api/admin/matches/:id/pause` | Admin-only pause |

## Phase 3 realtime

The match centre uses `ws://localhost:3000/ws?matchId=demo&since=<seq>` locally.
The hub replay-catches missed balls from the database, then streams Redis Pub/Sub
events across API replicas. Browser reconnects reuse the latest ball sequence
to avoid gaps and duplicates. Match-detail reads use a short-lived Redis cache
that is invalidated after every delivery or demo-cycle reset.

Run the 50-client benchmark while the API and Redis/PostgreSQL services are running:

```bash
cd api
npm run test:ws-load
```

The benchmark verifies reconnect replay and prints min/p50/p95/p99 fan-out latency.

Docker Compose also includes API and Nginx-served web containers:

```bash
docker compose up --build postgres redis api web
```

Open `http://localhost:8080`. Set `RUN_SIMULATOR=true` on exactly one API replica;
the Redis distributed lock prevents duplicate demo-match advancement.

