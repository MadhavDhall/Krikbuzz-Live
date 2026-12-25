import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { prisma } from '../src/db.js';

if (process.env.PHASE8_DISPOSABLE !== '1') {
  throw new Error('Use only with a disposable seeded database; set PHASE8_DISPOSABLE=1');
}

const replicas = ['http://api-1:3000', 'http://api-2:3000'];
const sockets = [];
let userId;

async function request(base, path, options = {}) {
  const response = await fetch(`${base}${path}`, options);
  if (!response.ok) throw new Error(`${path} returned ${response.status}: ${await response.text()}`);
  return response;
}

function connect(base) {
  const socket = new WebSocket(`${base.replace('http:', 'ws:')}/ws?matchId=demo&since=0`);
  const events = [];
  socket.on('message', (message) => events.push(JSON.parse(message.toString())));
  socket.on('error', (error) => console.error('WebSocket error:', error.message));
  sockets.push(socket);
  return { socket, events };
}

async function waitFor(client, predicate) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const event = client.events.find(predicate);
    if (event) return event;
    if (client.socket.readyState === WebSocket.CLOSED) throw new Error('Replica WebSocket closed');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for replica event');
}

try {
  const match = await prisma.match.findUnique({ where: { id: 'demo' } });
  if (!match || match.status !== 'scheduled' || match.lastSeq !== 0) {
    throw new Error('Replica test requires a fresh, scheduled demo match');
  }

  const signup = await request(replicas[0], '/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `replica-${randomUUID()}@example.test`, password: randomUUID(), name: 'Replica Test' }),
  });
  const user = (await signup.json()).user;
  userId = BigInt(user.id);
  const cookie = signup.headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('Signup did not return a session cookie');
  await prisma.user.update({ where: { id: userId }, data: { isAdmin: true } });
  const headers = { cookie, 'content-type': 'application/json' };

  for (const replica of replicas) {
    const status = await (await request(replica, '/api/admin/status', { headers })).json();
    if (status.simulator.enabled) throw new Error('Disable the simulator on both replicas for this test');
  }
  await request(replicas[0], '/api/admin/matches/demo/start', { method: 'POST', headers });
  const clients = replicas.map(connect);
  await Promise.all(clients.map((client) => waitFor(client, (event) => event.type === 'presence')));

  const delivery = await (await request(replicas[0], '/api/matches/demo/simulate', {
    method: 'POST', headers, body: JSON.stringify({ runsOffBat: 1 }),
  })).json();
  await Promise.all(clients.map((client) => waitFor(client,
    (event) => event.type === 'ball' && event.ball.seq === delivery.ball.seq)));

  const clientId = randomUUID();
  const chat = await (await request(replicas[1], '/api/matches/demo/chat', {
    method: 'POST', headers, body: JSON.stringify({ text: 'Good match today', clientId }),
  })).json();
  await Promise.all(clients.map((client) => waitFor(client,
    (event) => event.type === 'chat' && event.message.id === chat.message.id && event.message.clientId === clientId)));
  console.log('Both replicas received the same ball and chat events.');
} catch (error) {
  console.error('Replica test failed:', error.message);
  process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.terminate();
  if (userId) await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
}
