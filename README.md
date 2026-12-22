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
4. Create/apply the local database schema and start the API:
   `npm run db:migrate && npm run dev`
5. In another terminal, install and start the web scaffold:
   `cd web && npm install && npm run dev`

For browser calls from a different frontend origin, set `CORS_ORIGIN` in
`api/.env` (the example defaults to `http://localhost:5173`). Auth uses an
HttpOnly cookie, so the API enables credentialed CORS for that exact origin.

Verify the API with `curl http://localhost:3000/api/health`.

## Phase 1 auth flow

Open `http://localhost:5173` to use the responsive signup/login UI. The API
stores the JWT in an HttpOnly cookie and validates it against
`GET /api/auth/me` on reload. The web client keeps only the fan's name and
email in React Context. Signup always creates a `fan`; admin access is
controlled only by the database `users.is_admin` column.

To create an optional local fan account from the command line, set
`DEMO_USER_EMAIL` and `DEMO_USER_PASSWORD` in `api/.env`, then run
`npm run db:seed`. Match and roster seed data is intentionally deferred to
Phase 2, when those Prisma models are introduced.

