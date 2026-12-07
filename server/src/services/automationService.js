/**
 * Automation service — the single entrypoint that wires jobs + integrations.
 *
 *   startAutomation({ workspaceId, userId, ... })  — register every schedule
 *     for a workspace and start the scheduler (idempotent per workspace).
 *   stopAutomation(workspaceId)                    — stop + forget it.
 *   getAutomationStatus(workspaceId)               — schedules, recent sync
 *     jobs, and honest integration statuses.
 *   triggerSync(kind, options)                     — run one sync now.
 *   monitorWorkspace(workspaceId, options)         — failed-job monitoring.
 *
 * The server entrypoint (src/index.js, owned by another agent) should call
 * bootAutomation() once at boot, after connecting to Mongo. It starts the
 * schedules for every workspace (on schedule) while POST /automation/sync
 * triggers individual jobs on demand. bootAutomation() is guarded: it runs
 * at most once per process and is skipped entirely when MONGODB_URI is not
 * set or Mongoose is not connected.
 */

import { Scheduler } from '../jobs/scheduler.js';
import { registerSyncJobs, runSyncJob, getSyncLogs, monitorFailedJobs } from '../jobs/syncJobs.js';
import { dailyDigest, weeklyDigest } from '../jobs/notifications.js';
import { getAllStatuses } from '../integrations/index.js';
import logger from '../utils/logger.js';

/** workspaceId (string) -> Scheduler. One scheduler per workspace. */
const schedulers = new Map();

/** bootAutomation() guard: at most one boot attempt per process. */
let bootAttempted = false;

/**
 * Boot entrypoint for the server entrypoint (src/index.js):
 *   await bootAutomation();
 * Starts the scheduled jobs for every workspace in the DB (on schedule;
 * on-demand runs go through triggerSync / POST /automation/sync).
 * Guarded: runs at most once per process, and is skipped when MONGODB_URI
 * is not set or Mongoose is not connected — so a server started without a
 * database never crashes on automation, it just logs and carries on.
 * @returns {Promise<{started:boolean, reason?:string, workspaces?:number, startedWorkspaces?:string[]}>}
 */
export async function bootAutomation({ trendTerms = [], redditSubreddits = ['selfpublish', 'writing'] } = {}) {
  if (bootAttempted) {
    logger.warn('[automation] bootAutomation() called twice in this process — ignoring second call');
    return { started: false, reason: 'already-booted' };
  }
  bootAttempted = true;
  if (!process.env.MONGODB_URI) {
    logger.warn('[automation] MONGODB_URI is not set — automation boot skipped (on-demand sync still works once Mongo is up)');
    return { started: false, reason: 'no-mongodb-uri' };
  }
  let mongoose;
  try {
    ({ default: mongoose } = await import('mongoose'));
  } catch (err) {
    logger.warn(`[automation] could not load mongoose — automation boot skipped: ${err.message}`);
    return { started: false, reason: 'mongoose-unavailable' };
  }
  if (mongoose.connection?.readyState !== 1) {
    logger.warn('[automation] MongoDB is not connected — automation boot skipped (start it after connectDB())');
    return { started: false, reason: 'mongodb-not-connected' };
  }
  let workspaces;
  try {
    const { default: Workspace } = await import('../models/Workspace.js');
    workspaces = await Workspace.find({}).select('_id defaultCurrency').lean();
  } catch (err) {
    logger.warn(`[automation] could not list workspaces — automation boot skipped: ${err.message}`);
    return { started: false, reason: 'workspace-list-failed' };
  }
  const startedWorkspaces = [];
  for (const ws of workspaces) {
    try {
      startAutomation({
        workspaceId: String(ws._id),
        workspaceCurrency: ws.defaultCurrency ?? 'MAD',
        trendTerms,
        redditSubreddits,
      });
      startedWorkspaces.push(String(ws._id));
    } catch (err) {
      logger.warn(`[automation] could not start automation for workspace ${ws._id}: ${err.message}`);
    }
  }
  logger.info(`[automation] boot complete: ${startedWorkspaces.length}/${workspaces.length} workspace(s) scheduled`);
  return { started: true, workspaces: workspaces.length, startedWorkspaces };
}

export function startAutomation({
  workspaceId,
  userId = null,
  workspaceCurrency = 'MAD',
  trendTerms = [],
  redditSubreddits = ['selfpublish', 'writing'],
} = {}) {
  if (!workspaceId) throw new Error('startAutomation requires a workspaceId.');
  const key = String(workspaceId);
  if (schedulers.has(key)) {
    logger.warn(`[automation] scheduler already running for workspace ${key}`);
    return schedulers.get(key);
  }
  const scheduler = new Scheduler({ logger });
  registerSyncJobs(scheduler, { workspaceId, userId, workspaceCurrency, trendTerms, redditSubreddits });

  // Daily digest (morning window, see SOURCE_SCHEDULES['daily-digest']).
  scheduler.register('daily-digest', {
    workspaceId, userId,
    handler: async () => {
      const end = new Date();
      const start = new Date(Date.now() - 86400000);
      const fmt = (d) => d.toISOString().slice(0, 10);
      const notification = await dailyDigest(workspaceId, { userId, start: fmt(start), end: fmt(end) });
      return { recordsProcessed: 1, recordsCreated: notification ? 1 : 0, meta: { kind: 'daily-digest' } };
    },
  });

  // Weekly report (Monday morning window).
  scheduler.register('weekly-report', {
    workspaceId, userId,
    handler: async () => {
      const end = new Date();
      const start = new Date(Date.now() - 7 * 86400000);
      const prevEnd = new Date(Date.now() - 7 * 86400000);
      const prevStart = new Date(Date.now() - 14 * 86400000);
      const fmt = (d) => d.toISOString().slice(0, 10);
      const notification = await weeklyDigest(workspaceId, {
        userId, start: fmt(start), end: fmt(end), previousStart: fmt(prevStart), previousEnd: fmt(prevEnd),
      });
      return { recordsProcessed: 1, recordsCreated: notification ? 1 : 0, meta: { kind: 'weekly-report' } };
    },
  });

  scheduler.start();
  schedulers.set(key, scheduler);
  logger.info(`[automation] started for workspace ${key} (${scheduler.listSchedules().length} schedules)`);
  return scheduler;
}

export function stopAutomation(workspaceId) {
  const key = String(workspaceId);
  const scheduler = schedulers.get(key);
  if (!scheduler) return false;
  scheduler.stop();
  schedulers.delete(key);
  logger.info(`[automation] stopped for workspace ${key}`);
  return true;
}

export function getScheduler(workspaceId) {
  return schedulers.get(String(workspaceId)) ?? null;
}

export async function getAutomationStatus(workspaceId) {
  const scheduler = getScheduler(workspaceId);
  const [syncLogs, integrations] = await Promise.all([
    getSyncLogs(workspaceId, { limit: 10 }),
    getAllStatuses(),
  ]);
  return {
    workspaceId: String(workspaceId),
    scheduler: scheduler ? scheduler.getStatus() : { started: false, schedules: [] },
    recentSyncJobs: syncLogs,
    integrations,
  };
}

export async function triggerSync(kind, options = {}) {
  return runSyncJob(kind, options);
}

export async function monitorWorkspace(workspaceId, options = {}) {
  return monitorFailedJobs(workspaceId, options);
}

export default { startAutomation, bootAutomation, stopAutomation, getScheduler, getAutomationStatus, triggerSync, monitorWorkspace };
