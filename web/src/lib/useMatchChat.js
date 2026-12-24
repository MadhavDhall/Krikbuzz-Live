import { useCallback, useEffect, useRef, useState } from 'react';
import { getChatMessages, sendChatMessage } from './matches.js';

const MAX_MESSAGES = 100;
const FINAL_STATUSES = [400, 401, 404, 409, 422];

// randomUUID is unavailable on plain-HTTP LAN addresses, which are used for phone testing.
const createClientId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function mergeMessages(current, incoming) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, { ...byId.get(message.id), ...message });
  return [...byId.values()]
    .sort((a, b) => Number(a.id) - Number(b.id))
    .slice(-MAX_MESSAGES);
}

/**
 * Holds one match's chat: history, live messages, and messages still being sent.
 * @param {string} matchId
 * @param {number|null} cycle
 * @returns {{ messages: Array<object>, outbox: Array<object>, isLoaded: boolean, error: string, cooldownUntil: number,
 *   send: (text: string) => void, retry: (item: object) => void, discard: (clientId: string) => void,
 *   add: (matchId: string, incoming: Array<object>) => void, reload: (matchId: string) => Promise<void> }}
 */
export function useMatchChat(matchId, cycle) {
  const [chat, setChat] = useState({ matchId: '', cycle: null, messages: [], isLoaded: false });
  const [outbox, setOutbox] = useState([]);
  const [error, setError] = useState('');
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const selected = useRef({ matchId, cycle });
  const queue = useRef(Promise.resolve());
  selected.current = { matchId, cycle };

  const add = useCallback((forMatch, incoming, isHistory = false) => {
    const currentCycle = selected.current.cycle;
    if (forMatch !== selected.current.matchId || currentCycle == null) return;
    const messages = incoming.filter((message) => message.cycle === currentCycle);
    setChat((current) => {
      const isSameMatch = current.matchId === forMatch && current.cycle === currentCycle;
      return {
        matchId: forMatch,
        cycle: currentCycle,
        messages: mergeMessages(isSameMatch ? current.messages : [], messages),
        isLoaded: isHistory || (isSameMatch && current.isLoaded),
      };
    });
  }, []);

  const reload = useCallback(async (forMatch) => {
    const expectedCycle = selected.current.cycle;
    if (forMatch !== selected.current.matchId || expectedCycle == null) return;
    try {
      const result = await getChatMessages(forMatch);
      if (forMatch !== selected.current.matchId || expectedCycle !== selected.current.cycle) return;
      if (result.cycle !== expectedCycle) return;
      add(forMatch, result.messages, true);
      setError('');
    } catch (loadError) {
      if (forMatch === selected.current.matchId && expectedCycle === selected.current.cycle) {
        setError(loadError.message);
      }
    }
  }, [add]);

  useEffect(() => {
    setError('');
    setOutbox((current) => current.filter((item) => item.matchId === matchId && item.cycle === cycle));
    if (matchId && cycle != null) void reload(matchId);
  }, [matchId, cycle, reload]);

  // Sends run one after another so a fan's messages keep the order they were typed in.
  const enqueue = useCallback(({ clientId, matchId: target, cycle: targetCycle, text }) => {
    const update = (changes) => setOutbox((current) => current.map((item) => (
      item.clientId === clientId ? { ...item, ...changes } : item
    )));
    queue.current = queue.current.then(async () => {
      if (selected.current.matchId !== target || selected.current.cycle !== targetCycle) return;
      try {
        const message = await sendChatMessage(target, text, clientId, targetCycle);
        add(target, [message]);
        setOutbox((current) => current.filter((item) => item.clientId !== clientId));
      } catch (sendError) {
        const isTooFast = sendError.status === 429;
        if (isTooFast) setCooldownUntil(Date.now() + (sendError.retryAfterSeconds ?? 10) * 1000);
        update({
          status: 'failed',
          error: isTooFast ? 'Sending too fast' : sendError.message,
          canRetry: !FINAL_STATUSES.includes(sendError.status),
        });
      }
    });
  }, [add]);

  const send = useCallback((text) => {
    const item = { clientId: createClientId(), ...selected.current, text: text.trim(), status: 'sending' };
    setOutbox((current) => [...current, item]);
    enqueue(item);
  }, [enqueue]);

  const retry = useCallback((item) => {
    setOutbox((current) => [
      ...current.filter((other) => other.clientId !== item.clientId),
      { ...item, status: 'sending', error: undefined },
    ]);
    enqueue(item);
  }, [enqueue]);

  const discard = useCallback((clientId) => {
    setOutbox((current) => current.filter((item) => item.clientId !== clientId));
  }, []);

  const isCurrent = chat.matchId === matchId && chat.cycle === cycle;
  const messages = isCurrent ? chat.messages : [];
  // The live event can arrive before the POST response, so hide anything already delivered.
  const delivered = new Set(messages.map((message) => message.clientId));

  return {
    messages,
    outbox: outbox.filter((item) => item.matchId === matchId && item.cycle === cycle && !delivered.has(item.clientId)),
    isLoaded: isCurrent && chat.isLoaded,
    error,
    cooldownUntil,
    send,
    retry,
    discard,
    add,
    reload,
  };
}
