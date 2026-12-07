/**
 * Scheduled sync jobs — what actually runs on each schedule.
 *
 * Jobs are registered on a Scheduler (see scheduler.js) by
 * automationService.startAutomation(). Each job handler:
 *   - calls the right adapter (fx / ads / trends / reddit),
 *   - NEVER invents data: a not-configured adapter fails the run with a
 *     clear NOT_CONFIGURED error (retryable: false) instead of fake data,
 *   - returns { recordsProcessed, recordsCreated, meta } for the SyncJob.
 *
 * KDP has no API, so there is no "KDP sync" job — the kdp-import-reminder
 * job only creates a reminder notification when no import has landed
 * recently. That honesty is the feature: the user is never told a sync
 * happened when it did not.
 *
 * Failed-job monitoring: monitorFailedJobs() lists SyncJobs that failed in
 * a window and, past a threshold, creates a Notification so a broken
 * integration does not fail silently.
 */

import { Scheduler, SOURCE_SCHEDULES } from './scheduler.js';
import { FxAdapter } from '../integrations/fxAdapter.js';
import { AdsAdapter } from '../integrations/adsAdapter.js';
import { GoogleTrendsAdapter } from '../integrations/googleTrendsAdapter.js';
import { RedditAdapter } from '../integrations/redditAdapter.js';
import { fxStore } from '../services/importService.js';
import { createNotification } from './notifications.js';
import logger from '../utils/logger.js';

async function loadModels() {
  try {
    const [syncJobMod, importJobMod] = await Promise.all([
      import('../models/SyncJob.js'),
      import('../models/ImportJob.js'),
    ]);
    return { SyncJob: syncJobMod.default, ImportJob: importJobMod.default };
  } catch {
    return { SyncJob: null, ImportJob: null };
  }
}

/** Default FX pairs for a workspace (USD/GBP/EUR → workspace currency). */
export function defaultFxPairs(workspaceCurrency = 'MAD') {
  const to = (workspaceCurrency ?? 'MAD').toUpperCase();
  const pairs = [['USD', to], ['EUR', to], ['GBP', to]];
  return pairs.filter(([from, q]) => from !== q);
}

/**
 * Register all standard sync jobs for a workspace on a scheduler.
 * Returns the scheduler (for chaining). Jobs do NOT run until scheduler.start().
 */
export function registerSyncJobs(scheduler, { workspaceId, userId, workspaceCurrency = 'MAD', trendTerms = [], redditSubreddits = ['selfpublish', 'writing'] } = {}) {
  if (!(scheduler instanceof Scheduler)) throw new Error('registerSyncJobs requires a Scheduler instance.');
  if (!workspaceId) throw new Error('registerSyncJobs requires a workspaceId.');

  // --- FX rates (daily) ----------------------------------------------------
  scheduler.register('fx-rates', {
    workspaceId, userId,
    handler: async () => {
      const fx = new FxAdapter({ store: fxStore });
      const pairs = defaultFxPairs(workspaceCurrency);
      const result = await fx.sync({ pairs });
      const ok = result.results.filter((r) => r.ok).length;
      return {
        recordsProcessed: result.results.length,
        recordsCreated: ok,
        meta: { pairs: result.results.map((r) => ({ pair: `${r.base}->${r.quote}`, ok: r.ok, rate: r.rate ?? null, error: r.error ?? null })) },
      };
    },
  });

  // --- Amazon Ads (hourly, only when configured) ---------------------------
  scheduler.register('amazon-ads', {
    workspaceId, userId,
    handler: async ({ log }) => {
      const ads = new AdsAdapter();
      const status = await ads.getStatus();
      if (!status.connected) {
        const err = new Error(status.message);
        err.code = 'NOT_CONFIGURED';
        err.retryable = false;
        throw err;
      }
      // Full automatic Ads sync needs a date range + profile; the scheduler
      // runs the last-7-days campaign report request and records the
      // report id for the download step (see syncAdsReport below).
      const end = new Date();
      const start = new Date(Date.now() - 7 * 86400000);
      const fmt = (d) => d.toISOString().slice(0, 10);
      const report = await ads.requestCampaignReport({ startDate: fmt(start), endDate: fmt(end) });
      log.info?.('[syncJobs] amazon-ads report requested', { reportId: report.reportId });
      return { recordsProcessed: 0, recordsCreated: 0, meta: { reportId: report.reportId ?? null, note: 'Report requested; download + import runs via syncAdsReport() when the report is ready.' } };
    },
  });

  // --- Google Trends (only when terms configured + live fetch enabled) ------
  if (trendTerms.length > 0) {
    scheduler.register('google-trends', {
      workspaceId, userId,
      handler: async () => {
        const trends = new GoogleTrendsAdapter();
        const results = [];
        for (const term of trendTerms) {
          try {
            const r = await trends.fetchInterestOverTime(term);
            results.push({ term, ok: true, points: r.preview?.length ?? 0 });
          } catch (err) {
            results.push({ term, ok: false, error: err.message });
          }
        }
        return {
          recordsProcessed: results.length,
          recordsCreated: results.filter((r) => r.ok).length,
          meta: { results },
        };
      },
    });
  }

  // --- Reddit demand signals ----------------------------------------------
  scheduler.register('reddit', {
    workspaceId, userId,
    handler: async () => {
      const reddit = new RedditAdapter();
      const terms = trendTerms.length > 0 ? trendTerms : ['coloring book', 'planner', 'journal'];
      const results = [];
      for (const term of terms.slice(0, 5)) {
        const signal = await reddit.demandSignal(term, redditSubreddits);
        results.push({ term, ok: true, posts: signal.perSubreddit.reduce((s, p) => s + (p.postCount ?? 0), 0) });
      }
      return { recordsProcessed: results.length, recordsCreated: 0, meta: { results, note: 'Reddit signals are research inputs for the opportunity scorer, not sales data.' } };
    },
  });

  // --- KDP import reminder (no API — reminder only) ------------------------
  scheduler.register('kdp-import-reminder', {
    workspaceId, userId,
    handler: async () => {
      const { ImportJob } = await loadModels();
      let lastImportAt = null;
      if (ImportJob) {
        const last = await ImportJob.findOne({ workspaceId }).sort({ createdAt: -1 }).lean();
        lastImportAt = last?.createdAt ?? null;
      }
      const daysSince = lastImportAt ? Math.floor((Date.now() - new Date(lastImportAt).getTime()) / 86400000) : null;
      if (daysSince !== null && daysSince < 7) {
        return { recordsProcessed: 0, recordsCreated: 0, meta: { lastImportAt, daysSince, note: 'Recent import found — no reminder sent.' } };
      }
      await createNotification({
        workspaceId, userId,
        type: 'import',
        title: 'Time to import your KDP reports',
        message: lastImportAt
          ? `Your last KDP import was ${daysSince} days ago. Download your latest sales/royalty report from the KDP dashboard and upload it to keep your analytics current.`
          : 'No KDP reports have been imported yet. Download your sales/royalty report from the KDP dashboard and upload it to see your analytics.',
        link: '/imports',
      });
      return { recordsProcessed: 0, recordsCreated: 1, meta: { lastImportAt, daysSince } };
    },
  });

  return scheduler;
}

/**
 * Run a single sync job immediately (manual trigger from the API).
 * @param {'fx-rates'|'amazon-ads'|'google-trends'|'reddit'|'kdp-import-reminder'} kind
 */
export async function runSyncJob(kind, { workspaceId, userId, workspaceCurrency = 'MAD', trendTerms = [], ...options } = {}) {
  const scheduler = new Scheduler({ logger });
  registerSyncJobs(scheduler, { workspaceId, userId, workspaceCurrency, trendTerms });
  // run() directly — no interval timers are started for a manual trigger.
  return scheduler.run(kind, { manual: true });
}

/** Sync-job history (what the automation routes list). */
export async function getSyncLogs(workspaceId, { status, kind, limit = 20 } = {}) {
  const { SyncJob } = await loadModels();
  if (!SyncJob) return [];
  const filter = { workspaceId };
  if (status) filter.status = status;
  if (kind) filter.kind = kind;
  return SyncJob.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
}

/**
 * Failed-job monitoring: find SyncJobs that failed in the last `windowHours`
 * and, when failures reach `threshold`, create one alert notification.
 * Returns { failedCount, alerted }.
 */
export async function monitorFailedJobs(workspaceId, { userId = null, windowHours = 24, threshold = 3 } = {}) {
  const { SyncJob } = await loadModels();
  if (!SyncJob) return { failedCount: 0, alerted: false, reason: 'SyncJob model unavailable' };
  const since = new Date(Date.now() - windowHours * 3600_000);
  const failed = await SyncJob.find({ workspaceId, status: 'failed', createdAt: { $gte: since } }).sort({ createdAt: -1 }).lean();
  if (failed.length < threshold) return { failedCount: failed.length, alerted: false };
  const byKind = failed.reduce((acc, j) => {
    acc[j.kind] = (acc[j.kind] ?? 0) + 1;
    return acc;
  }, {});
  await createNotification({
    workspaceId, userId,
    type: 'sync',
    title: `${failed.length} sync job(s) failed in the last ${windowHours}h`,
    message: `Failing syncs: ${Object.entries(byKind).map(([k, n]) => `${k} (${n})`).join(', ')}. Latest error: ${(failed[0].error ?? 'unknown').slice(0, 200)} Check the automation logs and integration settings.`,
    link: '/automation',
  });
  return { failedCount: failed.length, alerted: true, byKind };
}

export { SOURCE_SCHEDULES } from './scheduler.js';
export default { registerSyncJobs, runSyncJob, getSyncLogs, monitorFailedJobs, defaultFxPairs };
