import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { describeBall } from '../lib/balls.js';

const MAX_LENGTH = 280;
const GROUP_WINDOW_MS = 2 * 60 * 1000;
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function Icon({ path }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  );
}

const CHAT_ICON = 'M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 21l2-5.8A8.4 8.4 0 1 1 21 11.5Z';
const SEND_ICON = 'M4 12 20 4l-5 16-3-7-8-1Z';
const CLOSE_ICON = 'm6 9 6 6 6-6';

/** Keeps the score visible while the chat covers part of the match centre. */
function ScoreLine({ match }) {
  const { score } = match;
  const [overs, balls = 0] = String(score.overs).split('.').map(Number);
  const ballsLeft = match.formatOvers * 6 - (overs * 6 + balls);
  const chasing = match.status === 'live' && match.targetRuns && match.currentInnings === 2;
  const lastBall = match.recentBalls?.[0];

  return (
    <p className="chat-score">
      <strong>{match.battingTeam.shortName} {score.runs}/{score.wickets}</strong>
      <span>
        {match.status === 'completed'
          ? match.resultText
          : `${score.overs} ov${chasing ? ` · need ${Math.max(0, match.targetRuns - score.runs)} off ${ballsLeft}` : ''}`}
      </span>
      {lastBall && match.status === 'live' && (
        <span className="chat-last">
          Last ball
          <b className={`ball-chip ${describeBall(lastBall).tone}`}>{describeBall(lastBall).label}</b>
        </span>
      )}
    </p>
  );
}

function useSecondsUntil(timestamp) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    setNow(Date.now());
    if (timestamp <= Date.now()) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= timestamp) clearInterval(timer);
    }, 500);
    return () => clearInterval(timer);
  }, [timestamp]);

  return Math.max(0, Math.ceil((timestamp - now) / 1000));
}

// Mobile keyboards overlay fixed elements, so the sheet follows the visible viewport.
function useVisibleViewport(ref) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    function fit() {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      ref.current?.style.setProperty('--viewport-height', `${viewport.height}px`);
      ref.current?.style.setProperty('--keyboard-inset', `${inset}px`);
    }
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, [ref]);
}

function Messages({ chat, userId, cooldown }) {
  const listRef = useRef(null);
  const isAtBottom = useRef(true);
  const [hasNew, setHasNew] = useState(false);
  const { messages, outbox, isLoaded, error } = chat;
  const lastKey = `${messages.at(-1)?.id}:${outbox.length}`;

  function scrollToBottom() {
    listRef.current.scrollTop = listRef.current.scrollHeight;
    isAtBottom.current = true;
    setHasNew(false);
  }

  // Follow new messages unless the fan has scrolled up to read older ones.
  useLayoutEffect(() => {
    const isOwnSend = outbox.at(-1)?.status === 'sending';
    if (isAtBottom.current || isOwnSend) scrollToBottom();
    else setHasNew(true);
  }, [lastKey]);

  // The sheet changes height when the keyboard opens; stay pinned to the latest message.
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const list = listRef.current;
      if (isAtBottom.current && list) list.scrollTop = list.scrollHeight;
    });
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, []);

  function trackScroll({ currentTarget }) {
    isAtBottom.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 40;
    if (isAtBottom.current) setHasNew(false);
  }

  return (
    <div className="chat-body">
      <ol className="chat-messages" ref={listRef} onScroll={trackScroll} role="log" aria-label="Chat messages">
        {error && <li className="chat-empty" role="alert">{error}</li>}
        {!error && !messages.length && !outbox.length && (
          <li className="chat-empty">{isLoaded ? 'No messages yet. Say something about the match!' : 'Loading chat…'}</li>
        )}
        {messages.map((message, index) => {
          const previous = messages[index - 1];
          const isOwn = message.userId === userId;
          const isGrouped = previous?.userId === message.userId
            && new Date(message.createdAt) - new Date(previous.createdAt) < GROUP_WINDOW_MS;
          return (
            <li key={message.id} className={`${isOwn ? 'is-own' : ''}${isGrouped ? ' is-grouped' : ''}`}>
              <div className="chat-bubble">
                {!isOwn && !isGrouped && <strong>{message.name}</strong>}
                <span>{message.text}</span>
                <time dateTime={message.createdAt}>{timeFormat.format(new Date(message.createdAt))}</time>
              </div>
            </li>
          );
        })}
        {outbox.map((item) => (
          <li key={item.clientId} className={`is-own is-${item.status}`}>
            <div className="chat-bubble"><span>{item.text}</span></div>
            {item.status === 'sending' ? <small>Sending…</small> : (
              <small role="alert">
                Not sent · {item.error}
                {item.canRetry && <button type="button" disabled={cooldown > 0} onClick={() => chat.retry(item)}>Retry</button>}
                <button type="button" onClick={() => chat.discard(item.clientId)}>Remove</button>
              </small>
            )}
          </li>
        ))}
      </ol>
      {hasNew && <button type="button" className="chat-jump" onClick={scrollToBottom}>New messages ↓</button>}
    </div>
  );
}

function ChatSheet({ match, chat, userId, draft, onDraft, onClose }) {
  const sheetRef = useRef(null);
  const inputRef = useRef(null);
  const cooldown = useSecondsUntil(chat.cooldownUntil);
  const canSend = cooldown === 0 && Boolean(draft.trim());
  useVisibleViewport(sheetRef);

  // Focusing the input on a phone would open the keyboard over the match before it is wanted.
  useEffect(() => {
    const hasMouse = window.matchMedia('(pointer: fine)').matches;
    (hasMouse ? inputRef : sheetRef).current.focus({ preventScroll: true });
  }, []);

  function submit(event) {
    event.preventDefault();
    if (!canSend) return;
    chat.send(draft);
    onDraft('');
    window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 0);
  }

  return (
    <section
      className="chat-sheet"
      ref={sheetRef}
      tabIndex={-1}
      role="dialog"
      aria-label="Match chat"
      onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}
    >
      <header className="chat-header">
        <div>
          <h2>Match chat</h2>
          <ScoreLine match={match} />
        </div>
        <button type="button" onClick={onClose} aria-label="Close chat"><Icon path={CLOSE_ICON} /></button>
      </header>
      <Messages chat={chat} userId={userId} cooldown={cooldown} />
      {cooldown > 0 && <p className="chat-notice" role="status">Slow down a little. You can send again in {cooldown}s.</p>}
      <form className="chat-composer" onSubmit={submit}>
        <input
          ref={inputRef}
          aria-label="Message"
          placeholder="Message…"
          maxLength={MAX_LENGTH}
          enterKeyHint="send"
          autoComplete="off"
          inputMode="text"
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
        />
        {/* Keeping focus on the input stops the keyboard closing after every message. */}
        <button type="submit" aria-label="Send" disabled={!canSend} onPointerDown={(event) => event.preventDefault()}>
          <Icon path={SEND_ICON} />
        </button>
      </form>
    </section>
  );
}

/**
 * A floating chat that stays available while the fan browses the match centre.
 * @param {{ match: object, chat: ReturnType<typeof import('../lib/useMatchChat.js').useMatchChat>, isOpen: boolean, onOpenChange: (open: boolean) => void }} props
 * @returns {JSX.Element}
 */
export function ChatWidget({ match, chat, isOpen, onOpenChange }) {
  const { user } = useAuth();
  const [draft, setDraft] = useState('');
  const [seenId, setSeenId] = useState(null);
  const launcherRef = useRef(null);
  const wasOpen = useRef(false);
  const latestId = Number(chat.messages.at(-1)?.id ?? 0);

  // History present on arrival counts as read.
  useEffect(() => {
    if (chat.isLoaded && (isOpen || seenId === null)) setSeenId(latestId);
  }, [chat.isLoaded, isOpen, latestId, seenId]);

  useEffect(() => {
    if (wasOpen.current && !isOpen) launcherRef.current?.focus({ preventScroll: true });
    wasOpen.current = isOpen;
  }, [isOpen]);

  if (isOpen) {
    return (
      <ChatSheet match={match} chat={chat} userId={user.id} draft={draft} onDraft={setDraft} onClose={() => onOpenChange(false)} />
    );
  }

  const unread = seenId === null ? 0
    : chat.messages.filter((message) => Number(message.id) > seenId && message.userId !== user.id).length;

  return (
    <button
      type="button"
      className="chat-launcher"
      ref={launcherRef}
      onClick={() => onOpenChange(true)}
      aria-label={unread ? `Open match chat, ${unread} unread` : 'Open match chat'}
    >
      <Icon path={CHAT_ICON} />
      {unread > 0 && <span>{unread > 9 ? '9+' : unread}</span>}
    </button>
  );
}
