/**
 * Restricts delivery to known browser push services instead of arbitrary URLs.
 * @param {string} endpoint
 * @returns {boolean}
 */
export function isAllowedPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    const host = url.hostname;
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && (host === 'fcm.googleapis.com'
        || host === 'updates.push.services.mozilla.com'
        || host.endsWith('.push.apple.com')
        || host.endsWith('.notify.windows.com'));
  } catch {
    return false;
  }
}
