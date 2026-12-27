# WebSocket Benchmark

## Method

Run the benchmark against a stack with PostgreSQL and Redis available:

```bash
cd api
npm run test:ws-load
```

The benchmark opens 50 WebSocket clients, records the sequence emitted by the
first live delivery, verifies fan-out, closes 15 clients, reconnects them with
`since=<previous-seq>`, emits another delivery, and verifies both missed replay
and live catch-up delivery. It reports min/p50/p95/p99 latency.

## Acceptance thresholds

- 50 of 50 initial clients receive the emitted `seq`.
- All 15 reconnecting clients receive both the missed replay and the live ball.
- p95 fan-out latency is below 1000 ms.
- Reconnect catch-up has no missing sequences.

## Current measured result

Run date: 2026-12-27

Environment: Docker Compose production-like profile with PostgreSQL, Redis,
Nginx, `api-1`, and `api-2`; 50 WebSocket clients connected through
`ws://localhost:8080/ws`.

```json
{
  "clients": 50,
  "reconnects": 15,
  "lastSeq": 24449,
  "initialMissing": 0,
  "missingReconnectReceivers": 0,
  "minMs": 121,
  "p50Ms": 130,
  "p95Ms": 137,
  "p99Ms": 203,
  "maxMs": 203
}
```

Result: PASS. All 50 initial receivers and all 15 reconnecting receivers
received the required live and replay sequences. p95 was 137 ms, below the
1000 ms acceptance threshold.
