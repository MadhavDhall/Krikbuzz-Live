import WebSocket from 'ws';

const baseUrl = (process.env.BASE_URL ?? 'http://localhost:8080').replace(/\/$/, '');

async function check(path, name) {
  const response = await fetch(`${baseUrl}${path}`);
  if (!response.ok) {
    throw new Error(`${name} failed: ${response.status} ${response.statusText}`);
  }
  return response;
}

function checkWebSocket(matchId) {
  const url = new URL('/ws', baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('matchId', matchId);
  const socket = new WebSocket(url);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.terminate();
      reject(new Error('WebSocket presence timed out'));
    }, 10000);
    socket.on('message', (data) => {
      try {
        if (JSON.parse(data.toString()).type !== 'presence') return;
        clearTimeout(timer);
        socket.close();
        resolve();
      } catch (error) {
        clearTimeout(timer);
        socket.terminate();
        reject(error);
      }
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once('close', () => {
      clearTimeout(timer);
      reject(new Error('WebSocket closed before presence'));
    });
  });
}

try {
  const health = await check('/api/health', 'API health');
  const healthBody = await health.json();
  if (healthBody.status !== 'ok') {
    throw new Error(`API health returned unexpected status: ${JSON.stringify(healthBody)}`);
  }

  const matches = await (await check('/api/matches', 'Matches API')).json();
  if (!matches.matches?.some((match) => match.id === 'demo')) {
    throw new Error('Demo match is missing');
  }
  await check('/', 'Web app');
  await checkWebSocket('demo');
  console.log(`Smoke test passed: ${baseUrl}`);
} catch (error) {
  console.error(`Smoke test failed: ${error.message}`);
  process.exit(1);
}
