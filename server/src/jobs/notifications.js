/**
 * Notifications — daily/weekly digests and event alerts.
 *
 * Notifications are stored as Notification documents (type enum:
 * sync|insight|import|billing|system) so the UI bell can list them. The
 * content always comes from REAL aggregates (see ai/reports.js) — a digest
 * with no data says so instead of inventing numbers.
 *
 * All functions degrade gracefully when the model/DB is unavailable:
 * createNotification logs and returns null instead of crashing a job.
 */

import logger from '../utils/logger.js';

async function loadNotificationModel() {
  try {
    const mod = await import('../models/Notification.js');
    return mod.default;
  } catch {
    return null;
  }
}

/**
 * Create one notification. Returns the created doc, or null when the
 * model/DB is unavailable (the event is still logged).
 */
export async function createNotification({ workspaceId, userId = null, type = 'system', title, message, link = null }) {
  if (!workspaceId) throw new Error('createNotification requires a workspaceId.');
  if (!title || !message) throw new Error('createNotification requires a title and a message.');
  const Notification = await loadNotificationModel();
  if (!Notification) {
    logger.warn('[notifications] Notification model unavailable — notification logged only', { workspaceId, type, title });
    return null;
  }
  try {
    return await Notification.create({ workspaceId, userId, type, title, message, link });
  } catch (err) {
    logger.error('[notifications] failed to create notification', { message: err.message, workspaceId, type, title });
    return null;
  }
}

/** Build aggregates for a workspace (dynamic import keeps jobs decoupled from ai/). */
async function buildAggregates(workspaceId, options = {}) {
  const { buildAggregates: build } = await import('../ai/index.js');
  return build(workspaceId, options);
}

/**
 * Daily digest: yesterday's (or the requested period's) totals + top books
 * + analyst recommendations, as one 'insight' notification.
 */
export async function dailyDigest(workspaceId, { userId = null, start, end } = {}) {
  const { dailySummary, renderText } = await import('../ai/index.js');
  const aggregates = await buildAggregates(workspaceId, { start, end });
  const report = dailySummary(aggregates);
  const hasData = (aggregates.sales?.byBook?.length ?? 0) > 0 || (aggregates.ads?.byCampaign?.length ?? 0) > 0;
  const title = hasData
    ? `Daily summary: ${report.totals.units ?? 0} units, ${report.totals.royalty ?? 0} ${report.totals.currency} royalty`
    : 'Daily summary: no data yet';
  const message = hasData
    ? renderText(report)
    : 'No sales or advertising data for this period yet. Import a KDP report to start your daily summaries.';
  return createNotification({ workspaceId, userId, type: 'insight', title, message, link: '/dashboard' });
}

/** Weekly digest: week-over-week change + priorities. */
export async function weeklyDigest(workspaceId, { userId = null, start, end, previousStart, previousEnd } = {}) {
  const { weeklyReport, renderText } = await import('../ai/index.js');
  const [aggregates, previous] = await Promise.all([
    buildAggregates(workspaceId, { start, end }),
    previousStart && previousEnd ? buildAggregates(workspaceId, { start: previousStart, end: previousEnd }) : Promise.resolve(null),
  ]);
  const report = weeklyReport(aggregates, previous);
  const hasData = (aggregates.sales?.byBook?.length ?? 0) > 0 || (aggregates.ads?.byCampaign?.length ?? 0) > 0;
  const change = report.weekOverWeek?.royaltyChangePct;
  const title = hasData
    ? `Weekly report: royalty ${change == null ? 'n/a' : `${change >= 0 ? '+' : ''}${change}%`} vs last week`
    : 'Weekly report: no data yet';
  const message = hasData ? renderText(report) : 'No sales or advertising data for this week yet. Import a KDP report to start your weekly reports.';
  return createNotification({ workspaceId, userId, type: 'insight', title, message, link: '/dashboard' });
}

/** Alert when a sync fails (called by the scheduler / monitor). */
export async function notifySyncFailure(workspaceId, { userId = null, kind, error }) {
  return createNotification({
    workspaceId, userId,
    type: 'sync',
    title: `Sync failed: ${kind}`,
    message: `The ${kind} sync failed: ${String(error ?? 'unknown error').slice(0, 500)} No data was synced by this run.`,
    link: '/automation',
  });
}

/** Confirm a completed import. */
export async function notifyImportCompleted(workspaceId, { userId = null, fileName, insertedCount, skippedCount, importJobId }) {
  return createNotification({
    workspaceId, userId,
    type: 'import',
    title: `Import completed: ${fileName ?? 'report'}`,
    message: `Imported ${insertedCount ?? 0} rows${skippedCount ? `, skipped ${skippedCount} (duplicates/invalid)` : ''}. Your dashboard is up to date.`,
    link: importJobId ? `/imports/${importJobId}` : '/imports',
  });
}

export default { createNotification, dailyDigest, weeklyDigest, notifySyncFailure, notifyImportCompleted };
