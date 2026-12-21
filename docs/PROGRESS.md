# Progress

## 5-day plan

- [ ] Day 1: setup, DB schema, auth (signup/login/roles)
- [ ] Day 2: ball simulator, balls API, scorecard logic, `?since=` replay
- [ ] Day 3: WebSocket hub, Redis pub/sub, reconnect replay, Dockerfiles + Nginx, first deploy to EC2
- [ ] Day 4: predictions, leaderboard, chat with rate limit
- [ ] Day 5: AI features (commentary, ask, moderation), UI polish, docs, fixes

## Done so far

- [x] Created the monorepo structure and local PostgreSQL/Redis Compose setup.
- [x] Created the minimal API scaffold and health endpoint test.
- [x] Created the minimal React/Vite/Tailwind web scaffold.

## Next

- Implement the planned Day 1 database schema and authentication in the next task.

## Decisions log

- Use Tailwind CSS v3 configuration for a simple, explicit Vite scaffold.
- Use named Docker volumes so local PostgreSQL and Redis data survives container recreation.
- Require all API environment variables at startup so configuration errors fail early.

