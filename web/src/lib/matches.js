import { API_URL, ApiError } from './api.js';

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: { Accept: 'application/json', ...options.headers },
    });
  } catch {
    throw new ApiError('Unable to reach the live match service. Please try again.', 0);
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError('The live match service returned an unreadable response.', response.status);
  }
  if (!response.ok) {
    const error = new ApiError(data.error ?? 'Unable to load match data.', response.status);
    error.retryAfterSeconds = data.retryAfterSeconds;
    throw error;
  }
  return data;
}

/** @param {string} matchId @returns {Promise<{cycle: number, messages: Array<object>}>} Recent chat messages, oldest first. */
export function getChatMessages(matchId) {
  return request(`/matches/${encodeURIComponent(matchId)}/chat`);
}

/** @param {string} matchId @param {string} text @param {string} clientId @param {number} cycle @returns {Promise<object>} The stored message. */
export async function sendChatMessage(matchId, text, clientId, cycle) {
  const { message } = await request(`/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, clientId, cycle }),
  });
  return message;
}

/** @returns {Promise<Array<object>>} Current match summaries. */
export async function getMatches() {
  const { matches } = await request('/matches');
  return matches;
}

/** @param {string} matchId @returns {Promise<object>} Full match detail and scorecards. */
export async function getMatch(matchId) {
  const { match } = await request(`/matches/${encodeURIComponent(matchId)}`);
  return match;
}

/** @param {string} matchId @param {string} question @returns {Promise<{answer: string, grounded: boolean, factsUsed: Array<string>}>} */
export function askMatch(matchId, question) {
  return request(`/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
}

/** @param {string} matchId @returns {Promise<Array<object>>} Summaries for the current cycle. */
export async function getInningsSummaries(matchId) {
  const { summaries } = await request(`/matches/${encodeURIComponent(matchId)}/summaries`);
  return summaries;
}

/** @param {string} matchId @returns {Promise<Array<object>>} Top fans for the match. */
export async function getLeaderboard(matchId) {
  const { leaderboard } = await request(`/matches/${encodeURIComponent(matchId)}/leaderboard`);
  return leaderboard;
}

/** @param {string} matchId @returns {Promise<{ predictions: Array<object>, standing: object|null }>} */
export function getMyPredictions(matchId) {
  return request(`/matches/${encodeURIComponent(matchId)}/predictions/me`);
}

/** @param {string} matchId @param {{ innings: number, over: number, bucket: string, cycle?: number }} prediction @returns {Promise<object>} */
export function submitPrediction(matchId, prediction) {
  return request(`/matches/${encodeURIComponent(matchId)}/predictions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(prediction),
  });
}

/** @param {string} matchId @param {(event: object) => void} onEvent @param {number} [initialSince] @returns {{ close: () => void }} */
export function openMatchStream(matchId, onEvent, initialSince = 0) {
  let socket;
  let stopped = false;
  let since = Number.isSafeInteger(initialSince) ? initialSince : 0;
  let timer;

  function connect() {
    if (stopped) return;
    const apiUrl = new URL(API_URL, window.location.origin);
    apiUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${apiUrl.protocol}//${apiUrl.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`);
    let subscribed = false;
    socket.addEventListener('message', (message) => {
      try {
        const event = JSON.parse(message.data);
        if (event.type === 'ball' && Number.isSafeInteger(event.ball?.seq)) since = event.ball.seq;
        // The server sends presence once this socket has joined the room, so anything
        // fetched from now on cannot miss a live event.
        if (event.type === 'presence' && !subscribed) {
          subscribed = true;
          onEvent({ type: 'subscribed' });
        }
        onEvent(event);
      } catch {
        // Ignore malformed realtime events; the next refresh or reconnect will recover state.
      }
    });
    socket.addEventListener('close', () => {
      if (!stopped) timer = window.setTimeout(connect, 1000);
    });
  }

  connect();
  return {
    close() {
      stopped = true;
      window.clearTimeout(timer);
      socket?.close();
    },
  };
}
