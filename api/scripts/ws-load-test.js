import WebSocket from 'ws';
import { prisma } from '../src/db.js';
import { recordDelivery } from '../src/services/ballService.js';
import { realtimeBus, matchCache } from '../src/realtime/index.js';

const targetUrl = process.env.WS_URL ?? 'ws://localhost:3000/ws';
const clientCount = Number(process.env.WS_CLIENTS ?? 50);
const reconnectCount = Math.min(15, clientCount);

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.ceil(sorted.length * p) - 1] : 0;
}

function waitOpen(socket) {
  return new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
}

const clients = [];
for (let index = 0; index < clientCount; index += 1) {
  const socket = new WebSocket(`${targetUrl}?matchId=demo&since=0`);
  await waitOpen(socket);
  clients.push(socket);
}

const latencies = [];
const receivedSeqs = new Map(clients.map((socket) => [socket, new Set()]));
const receivedAt = new Map(clients.map((socket) => [socket, new Map()]));
for (const socket of clients) {
  socket.on('message', (payload) => {
    try {
      const event = JSON.parse(payload.toString());
      if (Number.isInteger(event.seq)) {
        receivedSeqs.get(socket)?.add(event.seq);
        receivedAt.get(socket)?.set(event.seq, Date.now());
      }
    } catch {
      // Ignore malformed non-JSON frames.
    }
  });
}

const emitStartedAt = Date.now();
const delivered = await recordDelivery('demo', null, { allowPaused: true });
await new Promise((resolve) => setTimeout(resolve, 250));

for (const socket of clients) {
  const arrivedAt = receivedAt.get(socket)?.get(delivered.ball.seq);
  if (arrivedAt) {
    latencies.push(arrivedAt - emitStartedAt);
  }
}
const initialMissing = clients.filter(
  (socket) => !receivedSeqs.get(socket)?.has(delivered.ball.seq),
).length;

const reconnecting = [];
for (let index = 0; index < reconnectCount; index += 1) {
  const oldSocket = clients[index];
  await new Promise((resolve) => {
    oldSocket.once('close', resolve);
    oldSocket.close();
  });
  const socket = new WebSocket(`${targetUrl}?matchId=demo&since=${delivered.ball.seq - 1}`);
  await waitOpen(socket);
  const seqs = new Set();
  receivedSeqs.set(socket, seqs);
  socket.on('message', (payload) => {
    try {
      const event = JSON.parse(payload.toString());
      if (Number.isInteger(event.seq)) seqs.add(event.seq);
    } catch {
      // Ignore malformed non-JSON frames.
    }
  });
  reconnecting.push(socket);
}

const beforeReconnect = await recordDelivery('demo', null, { allowPaused: true });
await new Promise((resolve) => setTimeout(resolve, 300));

const missingReconnectSeq = reconnecting.filter((socket) =>
  !receivedSeqs.get(socket)?.has(delivered.ball.seq) ||
  !receivedSeqs.get(socket)?.has(beforeReconnect.ball.seq)
).length;
const p50 = percentile(latencies, 0.50);
const p95 = percentile(latencies, 0.95);
const p99 = percentile(latencies, 0.99);
const maxLatency = Math.max(...latencies);

console.log(JSON.stringify({
  clients: clientCount,
  reconnects: reconnecting.length,
  lastSeq: beforeReconnect.ball.seq,
  initialMissing,
  missingReconnectReceivers: missingReconnectSeq,
  minMs: Math.min(...latencies),
  p50Ms: p50,
  p95Ms: p95,
  p99Ms: p99,
  maxMs: maxLatency,
}, null, 2));

for (const socket of [...clients, ...reconnecting]) {
  if (socket.readyState === WebSocket.OPEN) socket.close();
}
await new Promise((resolve) => setTimeout(resolve, 50));
await Promise.all([realtimeBus.close(), matchCache.close(), prisma.$disconnect()])
  .catch(() => {});

const failed = p95 >= 1000 || initialMissing > 0 || missingReconnectSeq > 0;
process.exit(failed ? 1 : 0);
