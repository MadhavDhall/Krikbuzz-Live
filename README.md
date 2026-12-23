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
partnership, bowling figures, and recent ball feed. It refreshes the match
detail every 2.5 seconds until the Phase 3 WebSocket feed is added.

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

