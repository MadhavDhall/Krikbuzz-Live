function pick(items, random) {
  return items[Math.min(items.length - 1, Math.floor(random() * items.length))];
}

/**
 * Creates a T20 delivery from an injectable random source for deterministic tests.
 * @param {number} over One-based over number.
 * @param {() => number} [random]
 * @returns {object} Delivery input for recordDelivery.
 */
export function simulateDelivery(over, random = Math.random) {
  const phase = over <= 6 ? 'powerplay' : over >= 16 ? 'death' : 'middle';
  const roll = random();
  const wicketChance = phase === 'death' ? 0.075 : phase === 'powerplay' ? 0.055 : 0.045;

  if (roll < 0.032) return { runsOffBat: 0, extras: 1, extraType: 'wide' };
  if (roll < 0.043) return { runsOffBat: 0, extras: 1, extraType: 'no_ball' };
  if (roll < 0.058) {
    return { runsOffBat: 0, extras: 1, extraType: roll < 0.0505 ? 'bye' : 'leg_bye' };
  }
  if (roll < 0.058 + wicketChance) {
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: 'none',
      wicketType: pick(['caught', 'bowled', 'lbw', 'run_out', 'stumped'], random),
    };
  }

  const outcomes = phase === 'death'
    ? [0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6, 6]
    : [0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 4, 4, 6];
  return { runsOffBat: pick(outcomes, random), extras: 0, extraType: 'none' };
}
