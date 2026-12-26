import { describe, expect, it } from 'vitest';
import { createSampleMatch } from '../scripts/generate-matches.js';
import { validateReplay } from '../src/simulator/replay.js';

describe('sample replay generation', () => {
  it('creates a deterministic complete match with commentary for every delivery', () => {
    const sample = createSampleMatch(42);
    expect(createSampleMatch(42)).toEqual(sample);
    expect(validateReplay(sample)).toEqual(sample);
    expect(new Set(sample.deliveries.map((ball) => ball.innings))).toEqual(new Set([1, 2]));
    expect(sample.deliveries.every((ball) => typeof ball.commentary === 'string' && ball.commentary.length > 0)).toBe(true);
    expect(sample.deliveries.filter((ball) => ball.shotType === 'cut')
      .every((ball) => ball.shotDirection === 'off side')).toBe(true);
    expect(sample.deliveries.filter((ball) => ball.shotType === 'pull')
      .every((ball) => ball.shotDirection === 'leg side')).toBe(true);
  });
});
