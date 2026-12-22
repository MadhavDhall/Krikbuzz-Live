# Krikbuzz Live

Krikbuzz Live is a real-time cricket match centre for live scoreboards,
ball-by-ball updates, predictions, leaderboards, fan chat, and match AI.

## How to run locally

1. Copy `api/.env.example` to `api/.env`.
2. Start local infrastructure:
   `docker compose up -d postgres redis`
3. Install API dependencies and generate the Prisma client:
   `cd api && npm install && npm run db:generate`
4. Create/apply the local database schema and start the API:
   `npm run db:migrate && npm run dev`
5. In another terminal, install and start the web scaffold:
   `cd web && npm install && npm run dev`

Verify the API with `curl http://localhost:3000/api/health`.

