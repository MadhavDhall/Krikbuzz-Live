# Krikbuzz Live Architecture

## System diagram

```mermaid
flowchart LR
    Browser["Web / PWA<br/>HTTP + WebSocket"] --> Nginx["Nginx reverse proxy"]
    Nginx --> API1["API replica 1<br/>Express + WebSocket hub"]
    Nginx --> API2["API replica 2<br/>Express + WebSocket hub"]

    API1 <--> PG["PostgreSQL<br/>Prisma ORM"]
    API2 <--> PG
    API1 <--> Redis["Redis<br/>Pub/Sub, cache, locks, limits"]
    API2 <--> Redis

    Simulator["Single Redis-coordinated<br/>ball simulator"] --> PG
    Simulator --> Redis
    API1 --> AI["Grounded AI service"]
    API2 --> AI
    AI --> Providers["Gemini Decisions + Groq"]
    AI --> PG
    API1 --> Push["Web Push / VAPID"]
    Push --> Browser
```

## Request flow

1. Nginx routes `/api` to Express and upgrades `/ws` to the WebSocket hub.
2. The API validates authentication and admin roles from the database-backed
   session user.
3. Deliveries are committed to PostgreSQL with a match-wide monotonic `seq`.
4. Redis Pub/Sub fans the committed event, chat, leaderboard, and commentary
   events to every API replica.
5. Reconnecting WebSockets replay `seq > since` from PostgreSQL, then drain
   buffered live events in sequence.
6. Redis coordinates the simulator, cache invalidation, chat limits, provider
   quota reservations, replay workers, and distributed locks.

## Data model

- `users`: bcrypt password hashes, names, joined-at timestamps, and the
  database-owned `is_admin` flag.
- `teams` and `players`: normalized teams and rosters.
- `match_squads`: match-specific batting order and captain/keeper metadata.
- `matches`: status, teams, innings, cycle, replay source/cursor, result, and
  the match-wide `last_seq`.
- `balls`: persisted, ordered deliveries with score, extras, wickets, player,
  shot, and commentary data.
- `predictions`: one fan pick per match cycle, innings, and over, plus scoring
  and points.
- `chat_messages`: cycle-scoped fan chat with legacy unscoped-message support.
- `innings_summaries`: one deterministic-grounded summary per match/cycle/innings.
- `push_subscriptions`: signed-in browser Push API subscription credentials.

The main uniqueness and transaction boundaries are the match-wide
`(matchId, seq)` ball key and the `(userId, matchId, cycle, innings, over)`
prediction key.

## Scaling and trade-offs

- PostgreSQL is the authoritative replay and match state source; Redis is a
  coordination and fan-out layer, not the source of truth.
- Redis Pub/Sub reduces cross-instance fan-out complexity, but a replay node
  does not recover missed Pub/Sub traffic if it is offline; the database replay
  cursor closes that gap.
- Single-pass JSON event publication and bounded WebSocket buffering protect
  the event loop and slow-client behavior.
- Horizontal API scaling requires Redis and Postgres; the demo simulator is
  enabled on exactly one instance.
- Match detail reads use short-lived Redis caching; writes invalidate cache
  entries instead of maintaining long-lived replicas of score state.
- Over scoring and AI work run after a delivery commits, so fan traffic and
  provider latency cannot roll back a ball write.
- AI answers use exact fact sheets and post-generation numeric verification.
  Refusals are preferred over unsupported claims.
- Provider quota reservations are conservative and Redis-backed across replicas;
  provider failures fail open for chat moderation and fall back to templates
  or deterministic answers.
- Ball history is retained across demo cycles and is never pruned. Match
  deletion is therefore avoided because the Prisma cascade can remove balls.
- The 50-client benchmark is deliberately local and reproducible; production
  capacity beyond that point requires load testing plus socket/CPU/RAM tuning.
