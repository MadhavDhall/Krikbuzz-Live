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
const receiveCounts = new Map();
let emitStartedAt = 0;
for (const socket of clients) {
  receiveCounts.set(socket, 0);
  socket.on('message', () => {
    receiveCounts.set(socket, receiveCounts.get(socket) + 1);
    if (emitStartedAt) latencies.push(Date.now() - emitStartedAt);
  });
}

emitStartedAt = Date.now();
const delivered = await recordDelivery('demo', null, { allowPaused: true });
await new Promise((resolve) => setTimeout(resolve, 100));

const reconnecting = [];
for (let index = 0; index < reconnectCount; index += 1) {
  const oldSocket = clients[index];
  const seq = delivered.ball.seq;
  await new Promise((resolve) => {
    oldSocket.once('close', resolve);
    oldSocket.close();
  });
  const socket = new WebSocket(`${targetUrl}?matchId=demo&since=${seq - 1}`);
  await waitOpen(socket);
  receiveCounts.set(socket, 0);
  socket.on('message', () => {
    receiveCounts.set(socket, receiveCounts.get(socket) + 1);
  });
  reconnecting.push(socket);
}

const beforeReconnect = await recordDelivery('demo', null, { allowPaused: true });
await new Promise((resolve) => setTimeout(resolve, 300));

const missing = reconnecting.some((socket) => receiveCounts.get(socket) === 0);
const p50 = percentile(latencies, 0.50);
const p95 = percentile(latencies, 0.95);
const p99 = percentile(latencies, 0.99);
const maxLatency = Math.max(...latencies);

console.log(JSON.stringify({
  clients: clientCount,
  reconnects: reconnecting.length,
  lastSeq: beforeReconnect.ball.seq,
  minMs: Math.min(...latencies),
  p50Ms: p50,
  p95Ms: p95,
  p99Ms: p99,
  maxMs: maxLatency,
  missingReconnectReceivers: missing,
}, null, 2));

for (const socket of [...clients, ...reconnecting]) {
  if (socket.readyState === WebSocket.OPEN) socket.close();
}
await new Promise((resolve) => setTimeout(resolve, 50));
await Promise.all([realtimeBus.close(), matchCache.close(), prisma.$disconnect()]);

if (p95 >= 1000 || missing) process.exit(1);
