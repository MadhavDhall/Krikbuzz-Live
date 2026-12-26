function pick(items, random) {
  return items[Math.min(items.length - 1, Math.floor(random() * items.length))];
}

function describeShot(runsOffBat, wicketType, random) {
  const options = runsOffBat === 6
    ? ['lofted drive', 'pull', 'sweep', 'flick']
    : runsOffBat === 4
      ? ['drive', 'cut', 'pull', 'sweep', 'glance']
      : runsOffBat > 0
        ? ['push', 'flick', 'drive', 'glance', 'cut']
        : wicketType === 'caught'
          ? ['edge', 'lofted drive', 'pull']
          : ['defence', 'leave', 'checked drive'];
  const shotType = pick(options, random);
  const directions = {
    'lofted drive': ['off side', 'straight'],
    drive: ['off side', 'straight'],
    'checked drive': ['off side', 'straight'],
    cut: ['off side'],
    edge: ['off side'],
    leave: ['off side'],
    pull: ['leg side'],
    sweep: ['leg side'],
    flick: ['leg side'],
    glance: ['leg side'],
    push: ['off side', 'leg side', 'straight'],
    defence: ['off side', 'leg side', 'straight'],
  };
  return { shotType, shotDirection: pick(directions[shotType], random) };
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

  if (roll < 0.032) return { runsOffBat: 0, extras: 1, extraType: 'wide', shotType: null, shotDirection: null };
  if (roll < 0.043) return { runsOffBat: 0, extras: 1, extraType: 'no_ball', shotType: null, shotDirection: null };
  if (roll < 0.058) {
    return { runsOffBat: 0, extras: 1, extraType: roll < 0.0505 ? 'bye' : 'leg_bye', shotType: null, shotDirection: null };
  }
  if (roll < 0.058 + wicketChance) {
    const wicketType = pick(['caught', 'bowled', 'lbw', 'run_out', 'stumped'], random);
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: 'none',
      wicketType,
      ...describeShot(0, wicketType, random),
    };
  }

  const outcomes = phase === 'death'
    ? [0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6, 6]
    : [0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 4, 4, 6];
  const runsOffBat = pick(outcomes, random);
  return { runsOffBat, extras: 0, extraType: 'none', ...describeShot(runsOffBat, null, random) };
}
