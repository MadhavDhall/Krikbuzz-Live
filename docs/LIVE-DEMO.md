# Two-Minute Live Demo

## Before presenting

1. Start the production-like stack and open `http://localhost:8080/admin`.
2. Sign in with a database-admin account.
3. Open `demo` in a fan browser window and keep it on the Live tab.
4. Disable or enable the simulator only for the demonstrations below.

## 0:00-0:20 - Live score and reconnect catch-up

Open the match, call out the current ball sequence, disconnect the browser
network, wait for several deliveries, reconnect, and show that the missed balls
appear once in strict sequence.

## 0:20-0:40 - Push and admin controls

On a subscribed mobile browser, open `/admin`, record a Wicket delivery for the
demo match, and show the match update plus wicket push notification.

## 0:40-1:00 - Prediction lock and score

Submit a prediction for the current over, show that the bucket locks after the
over starts, then finish the over and show the live leaderboard score update.

## 1:00-1:20 - Chat moderation

Submit a normal message, then show a blocked abusive message returning `422`.
Send five messages quickly and show the sixth returning `429` with retry timing.

## 1:20-1:40 - Grounded Match AI

Ask a factual current-match question and show the grounded answer. Ask an
off-topic or future-result question and show the deterministic refusal.

## 1:40-2:00 - Horizontal scaling

Send a ball through `api-1` and a chat message through `api-2`, or restart one
API replica, and show that fans continue receiving Redis-published match events.
Close with the architecture: Nginx, two API replicas, PostgreSQL, Redis Pub/Sub,
and the single Redis-coordinated simulator worker.
