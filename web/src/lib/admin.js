import { API_URL, ApiError } from './api.js';

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...options.headers },
    });
  } catch {
    throw new ApiError('Unable to reach the admin service. Please try again.', 0);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError('The admin service returned an unreadable response.', response.status);
  }
  if (!response.ok) throw new ApiError(data.error ?? 'Unable to complete that admin action.', response.status);
  return data;
}

/** @returns {Promise<{ simulator: { enabled: boolean, intervalMs: number } }>} */
export function getAdminRuntime() {
  return request('/admin/status');
}

/** @returns {Promise<Array<object>>} Available teams. */
export async function getTeams() {
  const { teams } = await request('/admin/teams');
  return teams;
}

/** @param {object} match Fixture details. @returns {Promise<object>} Created match. */
export async function createMatch(match) {
  const result = await request('/admin/matches', { method: 'POST', body: JSON.stringify(match) });
  return result.match;
}

/** @param {string} matchId @returns {Promise<{ match: object, changed: boolean }>} */
export function startMatch(matchId) {
  return request(`/admin/matches/${encodeURIComponent(matchId)}/start`, { method: 'POST' });
}

/** @param {string} matchId @returns {Promise<{ match: object, changed: boolean }>} */
export function pauseMatch(matchId) {
  return request(`/admin/matches/${encodeURIComponent(matchId)}/pause`, { method: 'POST' });
}

/** @returns {Promise<Array<object>>} Replay generation job manifests. */
export async function getReplayJobs() {
  const result = await request('/admin/replay/jobs');
  return result.jobs;
}

/** @param {object} job Replay job details. @returns {Promise<object>} */
export async function createReplayJob(job) {
  const result = await request('/admin/replay/jobs', { method: 'POST', body: JSON.stringify(job) });
  return result.job;
}

/** @param {string} jobId @returns {Promise<object>} */
export async function cancelReplayJob(jobId) {
  const result = await request(`/admin/replay/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
  return result.job;
}

/** @returns {Promise<Array<{ path: string, slotId: number }>>} Candidate replay files. */
export async function getReplayCandidates() {
  const result = await request('/admin/replay/candidates');
  return result.candidates;
}

/** @param {{ candidatePath: string, slotId: number }} activation */
export async function activateReplayCandidate(activation) {
  const result = await request('/admin/replay/candidates/activate', {
    method: 'POST',
    body: JSON.stringify(activation),
  });
  return result.activation;
}

/** @param {string} matchId @param {object} delivery @returns {Promise<object>} */
export function simulateOneDelivery(matchId, delivery = {}) {
  return request(`/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    body: JSON.stringify(delivery),
  });
}
