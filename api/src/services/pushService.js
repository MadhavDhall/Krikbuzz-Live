import * as webPush from 'web-push';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { isAllowedPushEndpoint } from './pushEndpoint.js';

function configureWebPush() {
  if (config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY) {
    webPush.setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY);
  }
}

configureWebPush();

/** @param {string} matchId @param {object} ball @returns {Promise<void>} Sends wicket notifications without affecting match writes. */
export async function dispatchWicketPush(matchId, ball) {
  if (!ball.wicketType || !config.VAPID_PUBLIC_KEY || !config.VAPID_PRIVATE_KEY) return;
  const [match, dismissed] = await Promise.all([
    prisma.match.findUnique({ where: { id: matchId }, select: { title: true } }),
    ball.dismissedPlayerId
      ? prisma.player.findUnique({ where: { id: BigInt(ball.dismissedPlayerId) }, select: { name: true } })
      : null,
  ]);
  const storedSubscriptions = await prisma.pushSubscription.findMany();
  const subscriptions = storedSubscriptions.filter((subscription) => isAllowedPushEndpoint(subscription.endpoint));
  if (subscriptions.length !== storedSubscriptions.length) {
    console.warn('Skipped unsupported push subscription endpoints');
  }
  if (!subscriptions.length) return;
  const payload = JSON.stringify({
    title: `Wicket at ${match?.title ?? 'the match'}`,
    body: `${dismissed?.name ?? 'A batter'} is out (${ball.wicketType.replaceAll('_', ' ')}).`,
    url: '/',
    tag: `wicket-${matchId}-${ball.seq}`,
  });
  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webPush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, payload);
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        await prisma.pushSubscription.deleteMany({ where: { id: subscription.id } });
      } else {
        console.error('Wicket push delivery failed', error.statusCode ?? error.message);
      }
    }
  }));
}
