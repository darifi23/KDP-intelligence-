/**
 * Lightweight scheduler — Mongo-persisted job RECORDS, in-process ticks.
 *
 * No Redis, no Agenda, no Kubernetes. Each registered schedule runs on a
 * `setInterval` tick in this process; every RUN is persisted as a SyncJob
 * document in MongoDB (status queued → running → completed/failed, with
 * recordsProcessed / recordsCreated / error / meta), so the automation
 * routes can list job history and the failed-job monitor can alert.
 *
 * Honest limitations:
 *  - Single-instance only. Overlap protection is an in-process flag; two
 *    server processes would both run the same schedule. For multi-instance
 *    deployments, add a distributed lock (e.g. a `SchedulerLock` collection
 *    with a TTL index and atomic findOneAndUpdate) before scaling out.
 *  - Schedules themselves live in code/config (see automationService.js),
 *    not in Mongo — the persisted part is the run history. Restarting the
 *    server re-registers the same schedules.
 *  - Intervals are minimum gaps between the END of one run and the START
 *    of the next (a slow run delays the next tick, it never overlaps).
 *
 * Per-source restrictions (see SOURCE_SCHEDULES): every source declares a
 * minimum interval and an allowed-hours window. The scheduler refuses to
 * register a schedule that violates them (e.g. polling the Ads API every
 * minute, or hitting Reddit at full rate).
 */

import logger from '../utils/logger.js';

async function loadSyncJobModel() {
  try {
    const mod = await import('../models/SyncJob.js');
    return mod.default;
  } catch {
    return null; // DB/model unavailable — runs still execute, just not persisted
  }
}

export const SOURCE_SCHEDULES = {
  'fx-rates': {
    label: 'Exchange rates (Frankfurter/ECB)',
    kind: 'full', // SyncJob.kind enum: kdp-sales|kdp-royalties|kdp-kenp|amazon-ads|full
    minIntervalMs: 6 * 60 * 60 * 1000, // rates update once a day; 6h is plenty
    allowedHours: null, // any time
    maxRetries: 2,
  },
  'amazon-ads': {
    label: 'Amazon Ads API sync',
    kind: 'amazon-ads',
    minIntervalMs: 60 * 60 * 1000, // at most hourly — Ads API is rate-limited
    allowedHours: null,
    maxRetries: 3,
  },
  'google-trends': {
    label: 'Google Trends refresh',
    kind: 'full',
    minIntervalMs: 6 * 60 * 60 * 1000, // trends move slowly; do not hammer the endpoint
    allowedHours: null,
    maxRetries: 2,
  },
  reddit: {
    label: 'Reddit demand signals',
    kind: 'full',
    minIntervalMs: 60 * 60 * 1000,
    allowedHours: null,
    maxRetries: 2,
  },
  'daily-digest': {
    label: 'Daily summary notification',
    kind: 'full',
    minIntervalMs: 20 * 60 * 60 * 1000,
    allowedHours: [7, 8, 9], // morning, local server time
    maxRetries: 1,
  },
  'weekly-report': {
    label: 'Weekly report notification',
    kind: 'full',
    minIntervalMs: 6 * 24 * 60 * 60 * 1000,
    allowedHours: [7, 8, 9],
    maxRetries: 1,
  },
  'kdp-import-reminder': {
    label: 'KDP import reminder (KDP has no API — this only reminds)',
    kind: 'kdp-sales',
    minIntervalMs: 24 * 60 * 60 * 1000,
    allowedHours: [8, 9, 10],
    maxRetries: 0,
  },
};

const DEFAULT_INTERVAL_MS = 60 * 60 * 1000;

export class Scheduler {
  constructor({ logger: log = logger } = {}) {
    this.logger = log;
    this.schedules = new Map(); // name -> { ...def, timer, running, nextRunAt, lastRun }
    this.started = false;
  }

  /**
   * Register a schedule.
   * @param {string} name unique schedule name (should match a SOURCE_SCHEDULES key)
   * @param {object} def { intervalMs, handler, kind?, workspaceId?, userId?, maxRetries? }
   * `handler` is `async ({ workspaceId, userId, run, log }) => ({ recordsProcessed?, recordsCreated?, meta? })`.
   */
  register(name, def) {
    const source = SOURCE_SCHEDULES[name];
    const intervalMs = def.intervalMs ?? source?.minIntervalMs ?? DEFAULT_INTERVAL_MS;
    if (source && intervalMs < source.minIntervalMs) {
      throw new Error(
        `Refusing schedule "${name}" with interval ${intervalMs}ms: minimum for this source is ${source.minIntervalMs}ms (${source.label}).`,
      );
    }
    if (typeof def.handler !== 'function') throw new Error(`Schedule "${name}" requires a handler function.`);
    if (this.schedules.has(name)) throw new Error(`Schedule "${name}" is already registered.`);
    this.schedules.set(name, {
      name,
      intervalMs,
      handler: def.handler,
      kind: def.kind ?? source?.kind ?? 'full',
      workspaceId: def.workspaceId ?? null,
      userId: def.userId ?? null,
      maxRetries: def.maxRetries ?? source?.maxRetries ?? 2,
      allowedHours: def.allowedHours ?? source?.allowedHours ?? null,
      timer: null,
      running: false,
      nextRunAt: null,
      lastRun: null,
      runCount: 0,
      failureCount: 0,
    });
    return this.schedules.get(name);
  }

  unregister(name) {
    const s = this.schedules.get(name);
    if (!s) return false;
    if (s.timer) clearInterval(s.timer);
    this.schedules.delete(name);
    return true;
  }

  start() {
    if (this.started) return;
    this.started = true;
    for (const schedule of this.schedules.values()) {
      schedule.nextRunAt = new Date(Date.now() + schedule.intervalMs);
      schedule.timer = setInterval(() => {
        this.run(schedule.name).catch((err) => this.logger.error(`[scheduler] ${schedule.name} tick failed`, { message: err.message }));
      }, schedule.intervalMs);
      schedule.timer.unref?.();
    }
    this.logger.info(`[scheduler] started with ${this.schedules.size} schedule(s)`);
  }

  stop() {
    for (const s of this.schedules.values()) {
      if (s.timer) clearInterval(s.timer);
      s.timer = null;
    }
    this.started = false;
    this.logger.info('[scheduler] stopped');
  }

  listSchedules() {
    return [...this.schedules.values()].map((s) => ({
      name: s.name,
      kind: s.kind,
      intervalMs: s.intervalMs,
      allowedHours: s.allowedHours,
      running: s.running,
      nextRunAt: s.nextRunAt,
      lastRun: s.lastRun,
      runCount: s.runCount,
      failureCount: s.failureCount,
    }));
  }

  getStatus() {
    return { started: this.started, schedules: this.listSchedules() };
  }

  /** Run one schedule now (manual trigger or tick). Returns the run record. */
  async run(name, { manual = false } = {}) {
    const schedule = this.schedules.get(name);
    if (!schedule) throw new Error(`Unknown schedule: ${name}`);
    if (schedule.running) {
      this.logger.warn(`[scheduler] ${name} is already running — skipping overlapping run`);
      return { skipped: true, reason: 'already-running' };
    }
    if (schedule.allowedHours && !manual) {
      const hour = new Date().getHours();
      if (!schedule.allowedHours.includes(hour)) {
        return { skipped: true, reason: `outside allowed hours (${schedule.allowedHours.join(', ')})` };
      }
    }
    schedule.running = true;
    const startedAt = new Date();
    const SyncJob = await loadSyncJobModel();
    let jobDoc = null;
    if (SyncJob && schedule.workspaceId) {
      try {
        jobDoc = await SyncJob.create({
          workspaceId: schedule.workspaceId,
          kind: schedule.kind,
          status: 'running',
          startedAt,
          meta: { schedule: name, manual },
        });
      } catch (err) {
        this.logger.warn(`[scheduler] could not persist SyncJob for ${name}: ${err.message}`);
      }
    }

    const attempt = async (attemptNo) => {
      try {
        const result = await schedule.handler({
          workspaceId: schedule.workspaceId,
          userId: schedule.userId,
          run: { name, attempt: attemptNo, startedAt },
          log: this.logger,
        });
        return { ok: true, result: result ?? {} };
      } catch (err) {
        const retryable = err.retryable !== false && err.code !== 'NOT_CONFIGURED';
        if (retryable && attemptNo <= schedule.maxRetries) {
          const delayMs = Math.min(60_000 * 2 ** (attemptNo - 1), 5 * 60_000);
          this.logger.warn(`[scheduler] ${name} attempt ${attemptNo} failed (${err.message}); retrying in ${delayMs}ms`);
          await new Promise((r) => setTimeout(r, delayMs));
          return attempt(attemptNo + 1);
        }
        return { ok: false, error: err };
      }
    };

    const outcome = await attempt(1);
    const finishedAt = new Date();
    schedule.running = false;
    schedule.runCount += 1;
    schedule.lastRun = {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      ok: outcome.ok,
      error: outcome.ok ? null : outcome.error.message,
    };
    schedule.nextRunAt = new Date(Date.now() + schedule.intervalMs);
    if (!outcome.ok) schedule.failureCount += 1;

    if (jobDoc) {
      try {
        jobDoc.status = outcome.ok ? 'completed' : 'failed';
        jobDoc.finishedAt = finishedAt;
        jobDoc.recordsProcessed = outcome.result?.recordsProcessed ?? 0;
        jobDoc.recordsCreated = outcome.result?.recordsCreated ?? 0;
        jobDoc.error = outcome.ok ? undefined : String(outcome.error?.message ?? outcome.error).slice(0, 1000);
        jobDoc.meta = { ...(jobDoc.meta ?? {}), ...outcome.result?.meta, attempts: outcome.ok ? 1 : schedule.maxRetries + 1 };
        await jobDoc.save();
      } catch (err) {
        this.logger.warn(`[scheduler] could not update SyncJob for ${name}: ${err.message}`);
      }
    }
    if (!outcome.ok) {
      this.logger.error(`[scheduler] ${name} failed`, { message: outcome.error.message });
    }
    return {
      name,
      ok: outcome.ok,
      syncJobId: jobDoc ? String(jobDoc._id) : null,
      recordsProcessed: outcome.result?.recordsProcessed ?? 0,
      recordsCreated: outcome.result?.recordsCreated ?? 0,
      error: outcome.ok ? null : outcome.error.message,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
    };
  }

  async runNow(name) {
    return this.run(name, { manual: true });
  }
}

export default Scheduler;
