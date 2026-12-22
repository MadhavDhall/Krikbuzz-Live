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
- [x] Added the users schema, password hashing, JWT signup/login, and bearer-token middleware.
- [x] Switched database access and schema management to Prisma ORM and Prisma migrations.
- [x] Added modular auth routes and Zod request validation for API and future web validation.

## Next

- Add auth integration tests and protected-route authorization in the next task.

## Decisions log

- Use Tailwind CSS v3 configuration for a simple, explicit Vite scaffold.
- Use named Docker volumes so local PostgreSQL and Redis data survives container recreation.
- Require all API environment variables at startup so configuration errors fail early.
- Use `bcryptjs` for password hashing to avoid native build requirements during local setup.
- Keep `is_admin` database-controlled; signup never accepts or derives a role/admin flag.
- Use Prisma ORM for future tables and migrations because the project will grow beyond the initial users table.
- Use Zod on both API and web packages so validation can follow the same library across the stack.
- Allow well-justified libraries and proactive engineering improvements because the project values secure, fast, maintainable production code.

