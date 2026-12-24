import { config } from '../config.js';
import { prisma } from '../db.js';
import { recordDelivery, restartCompletedMatch } from '../services/ballService.js';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';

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
let activeLock;
let activeLockOwner;

/**
 * Starts the demo match simulator when RUN_SIMULATOR is enabled.
 * Enable it on exactly one API instance when running multiple replicas.
 * @returns {() => void} Stops the simulator.
 */
export function startSimulator() {
  if (!config.RUN_SIMULATOR) return () => {};
  if (activeRunner) return () => activeRunner.stop();
  activeLockOwner = randomUUID();
  activeLock = new Redis(config.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  void activeLock.connect().catch((error) => console.error('Simulator Redis lock unavailable', error.message));

  activeRunner = createSimulatorRunner({
    intervalMs: config.SIMULATOR_INTERVAL_MS,
    tick: async () => {
      if (activeLock.status !== 'ready') return;
      const lockKey = 'krikbuzz:simulator:demo';
      const acquired = await activeLock.set(lockKey, activeLockOwner, 'PX', config.SIMULATOR_INTERVAL_MS * 2, 'NX');
      if (acquired !== 'OK') {
        const renewed = await activeLock.eval(
          'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("pexpire", KEYS[1], ARGV[2]) else return 0 end',
          1,
          lockKey,
          activeLockOwner,
          String(config.SIMULATOR_INTERVAL_MS * 2),
        );
        if (renewed !== 1) return;
      }
      const match = await prisma.match.findUnique({ where: { id: 'demo' } });
      if (!match) throw new Error('Demo match is missing; run the database seed first');
      // The restart takes its own tick so fans can predict the new cycle's first over.
      if (match.status === 'completed') await restartCompletedMatch(match.id);
      else if (match.status === 'live') await recordDelivery(match.id);
    },
  });
  activeRunner.start();
  return () => {
    activeRunner?.stop();
    activeRunner = undefined;
    activeLock?.quit().catch(() => {});
    activeLock = undefined;
  };
}
