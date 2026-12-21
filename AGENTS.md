# Krikbuzz Live Project Guide

## Project description

Krikbuzz Live is a real-time cricket match centre. This project is being built
incrementally over five days.

## Tech stack

- `api/`: Node.js 20+, plain JavaScript ES modules, Express, PostgreSQL via `pg`.
- `web/`: React, Vite, plain JavaScript/JSX, Tailwind CSS.
- Local infrastructure: Docker Compose with PostgreSQL and Redis.
- Testing: Vitest and Supertest in `api/`.

## Folder structure

- `api/`: backend application and tests.
- `web/`: frontend application.
- `docs/`: project progress and decisions.
- `docker-compose.yml`: local PostgreSQL and Redis services.

## Conventions

- Use English for code, comments, commit messages, README, and docs.
- Keep code simple and readable; comments explain why, not what.
- Add JSDoc to exported functions with params and return values.
- Use async/await and prefer named exports.
- Overs are 1-based (over 1 to 20) everywhere.
- Roles are only `fan` and `admin`; signup must never accept a role from its body.
- Validate request input explicitly because there is no type checking.
- Do not add unrequested features, libraries, or folders.
- Do not create database tables or auth code until planned.

## Standing rules

- After every task, update `docs/PROGRESS.md` with completed items, Done so far,
  Next, and decisions with one-line reasons.
- Update this file when structure, conventions, environment variables, endpoints,
  or technology choices change.
- Update `README.md` when setup or run steps change.
- Do not run `git commit`; the project owner commits changes.
- Finish one small task, report the summary, touched files, verification, and a
  suggested commit message, then wait for the next prompt.

