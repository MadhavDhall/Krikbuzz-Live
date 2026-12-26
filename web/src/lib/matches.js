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
  const all = [];
  let cursor = null;
  do {
    const page = await request(`/matches${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    all.push(...page.matches);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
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

/** @param {string} matchId @param {boolean} enabled @param {number} cycle @returns {Promise<{enabled: boolean, cycle: number}>} */
export function setCommentaryEnabled(matchId, enabled, cycle) {
  return request(`/matches/${encodeURIComponent(matchId)}/commentary-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled, cycle }),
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

/** @returns {Promise<{ publicKey: string }>} Gets the VAPID public key. */
export function getPushPublicKey() {
  return request('/push/vapid-public-key');
}

/** @param {PushSubscription} subscription @returns {Promise<{ subscribed: boolean }>} Saves this browser push subscription. */
export function subscribeToPush(subscription) {
  const { endpoint, keys } = subscription.toJSON();
  return request('/push/subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint, keys }),
  });
}

/** @param {string} endpoint @returns {Promise<{ subscribed: boolean }>} Removes this browser push subscription. */
export function unsubscribeFromPush(endpoint) {
  return request('/push/subscriptions', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  });
}

/** @param {string} matchId @param {(event: object) => void} onEvent @param {number} [initialSince] @returns {{ close: () => void }} */
export function openMatchStream(matchId, onEvent, initialSince = 0) {
  let socket;
  let stopped = false;
  let since = Number.isSafeInteger(initialSince) ? initialSince : 0;
  let timer;
  let retryDelay = 1000;
  let reconnectSince = since;
  let catchingUpCount = 0;
  let subscribed = false;
  const seenEvents = new Map();

  function deduplicate(event) {
    let key;
    if (event.type === 'ball' && Number.isSafeInteger(event.ball?.seq)) key = `ball:${event.ball.seq}`;
    else if (event.type === 'chat' && event.message?.clientId) key = `chat:${event.message.clientId}`;
    else if (event.type === 'match_reset' && Number.isSafeInteger(event.cycle)) key = `reset:${event.cycle}`;
    else if (event.type === 'commentary' && Number.isSafeInteger(event.seq)) key = `commentary:${event.seq}`;
    else if (event.type === 'leaderboard' && Number.isSafeInteger(event.cycle)) key = `leaderboard:${event.cycle}`;
    else if (event.type === 'innings_summary' && Number.isSafeInteger(event.cycle)) key = `summary:${event.cycle}:${event.innings}`;
    if (!key) return true;
    if (seenEvents.has(key)) return false;
    seenEvents.set(key, true);
    if (seenEvents.size > 500) seenEvents.delete(seenEvents.keys().next().value);
    return true;
  }

  function connect() {
    if (stopped) return;
    subscribed = false;
    catchingUpCount = 0;
    reconnectSince = since;
    onEvent({ type: 'connection', status: timer ? 'reconnecting' : 'connecting' });
    const apiUrl = new URL(API_URL, window.location.origin);
    apiUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${apiUrl.protocol}//${apiUrl.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`);
    socket.addEventListener('open', () => {
      onEvent({ type: 'connection', status: 'connecting' });
    });
    socket.addEventListener('message', (message) => {
      try {
        const event = JSON.parse(message.data);
        if (event.type === 'ball' && Number.isSafeInteger(event.ball?.seq)) {
          since = Math.max(since, event.ball.seq);
          if (!subscribed && event.ball.seq > reconnectSince) {
            catchingUpCount += 1;
            onEvent({ type: 'connection', status: 'catching-up', count: catchingUpCount });
          }
        }
        if (event.type === 'match_reset' && Number.isSafeInteger(event.cycle)) {
          since = 0;
        }
        if (!deduplicate(event)) return;
        // The server sends presence once this socket has joined the room, so anything
        // fetched from now on cannot miss a live event.
        if (event.type === 'presence' && !subscribed) {
          subscribed = true;
          retryDelay = 1000;
          onEvent({ type: 'connection', status: 'live', viewers: event.viewers });
          onEvent({ type: 'subscribed' });
        }
        onEvent(event);
      } catch {
        // Ignore malformed realtime events; the next refresh or reconnect will recover state.
      }
    });
    socket.addEventListener('close', () => {
      if (stopped) return;
      onEvent({ type: 'connection', status: 'reconnecting' });
      timer = window.setTimeout(() => {
        timer = undefined;
        connect();
      }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30000);
    });
    socket.addEventListener('error', () => {
      socket?.close();
    });
  }

  function goOnline() {
    if (!stopped && socket?.readyState !== WebSocket.OPEN) {
      window.clearTimeout(timer);
      timer = undefined;
      retryDelay = 1000;
      connect();
    }
  }
  window.addEventListener('online', goOnline);

  connect();
  return {
    close() {
      stopped = true;
      window.removeEventListener('online', goOnline);
      window.clearTimeout(timer);
      socket?.close();
    },
    resetCursor(nextSince = 0) {
      since = Number.isSafeInteger(nextSince) ? nextSince : 0;
    },
  };
}
