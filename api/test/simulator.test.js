import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSimulatorRunner } from '../src/simulator/runner.js';

afterEach(() => vi.useRealTimers());

describe('simulator runner', () => {
  it('prevents overlapping ticks and stops its interval cleanly', async () => {
    vi.useFakeTimers();
    let finishTick;
    const tick = vi.fn(() => new Promise((resolve) => {
      finishTick = resolve;
    }));
    const runner = createSimulatorRunner({ intervalMs: 1000, tick, logger: { error: vi.fn() } });
    runner.start();

    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);
    expect(tick).toHaveBeenCalledTimes(1);

    finishTick();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(1000);
    expect(tick).toHaveBeenCalledTimes(2);

    runner.stop();
    finishTick();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(5000);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it('reports tick failures and continues on the next interval', async () => {
    vi.useFakeTimers();
    const logger = { error: vi.fn() };
    const tick = vi.fn()
      .mockRejectedValueOnce(new Error('database unavailable'))
      .mockResolvedValueOnce(undefined);
    const runner = createSimulatorRunner({ intervalMs: 1000, tick, logger });
    runner.start();

    await vi.advanceTimersByTimeAsync(1000);
    expect(logger.error).toHaveBeenCalledWith('Demo simulator tick failed', expect.any(Error));
    await vi.advanceTimersByTimeAsync(1000);
    expect(tick).toHaveBeenCalledTimes(2);

    runner.stop();
  });
});
