/**
 * @param {object} ball A recorded delivery.
 * @returns {{ label: string, tone: 'wicket'|'six'|'four'|'' }} Short scoreboard notation and its highlight.
 */
export function describeBall({ wicketType, extraType, runsOffBat, extras }) {
  if (wicketType) return { label: 'W', tone: 'wicket' };
  if (extraType === 'wide') return { label: 'Wd', tone: '' };
  if (extraType === 'no_ball') return { label: 'Nb', tone: '' };
  if (runsOffBat === 6) return { label: '6', tone: 'six' };
  if (runsOffBat === 4) return { label: '4', tone: 'four' };
  return { label: String(runsOffBat + extras), tone: '' };
}
