/**
 * @param {string|number} overNotation
 * @returns {number}
 */
export function currentOverNumber(overNotation) {
  const completedOvers = Math.floor(Number(overNotation) || 0);
  return completedOvers + 1;
}

/**
 * @param {string|number} overNotation
 * @returns {number}
 */
export function finishedOverNumber(overNotation) {
  const [completedOvers = 0, ballsInOver = 0] = String(overNotation).split('.').map(Number);
  if (completedOvers === 0 && ballsInOver === 0) return 0;
  return ballsInOver > 0 ? completedOvers + 1 : completedOvers;
}
