import { config } from '../config.js';
import { prisma } from '../db.js';
import { recordDelivery, restartCompletedMatch } from '../services/ballService.js';

/**
 * Creates a non-overlapping interval runner.
 * @param {{ intervalMs: number, tick: () => Promise<void>, logger?: Pick<Console, 'error'> }} options
 * @returns {{ start: () => void, stop: () => void, runOnce: () => Promise<void> }}
 */
export function createSimulatorRunner({ intervalMs, tick, logger = console }) {
  let timer = null;
  let inFlight = false;

  async function runOnce() {
    if (inFlight) return;
    inFlight = true;
    try {
      await tick();
    } catch (error) {
      logger.error('Demo simulator tick failed', error);
    } finally {
      inFlight = false;
    }
  }

  return {
    start() {
      if (timer) return;
      timer = setInterval(() => void runOnce(), intervalMs);
      timer.unref?.();
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    },
    runOnce,
  };
}

let activeRunner;

/**
 * Starts the demo match simulator when RUN_SIMULATOR is enabled.
 * Enable it on exactly one API instance when running multiple replicas.
 * @returns {() => void} Stops the simulator.
 */
export function startSimulator() {
  if (!config.RUN_SIMULATOR) return () => {};
  if (activeRunner) return () => activeRunner.stop();

  activeRunner = createSimulatorRunner({
    intervalMs: config.SIMULATOR_INTERVAL_MS,
    tick: async () => {
      const match = await prisma.match.findUnique({ where: { id: 'demo' } });
      if (!match) throw new Error('Demo match is missing; run the database seed first');
      if (match.status === 'completed') await restartCompletedMatch(match.id);
      else if (match.status !== 'live') return;
      await recordDelivery(match.id);
    },
  });
  activeRunner.start();
  return () => {
    activeRunner?.stop();
    activeRunner = undefined;
  };
}
