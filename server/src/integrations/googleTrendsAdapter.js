/**
 * Google Trends adapter.
 *
 * There is NO official Google Trends API. The honest integration is:
 *   1. The user exports a Trends CSV from trends.google.com (interest over
 *      time / related queries) and imports it here — reportType 'trends',
 *      parsed by the normal import pipeline.
 *   2. Optionally, an env-gated fetch of the public Trends "explore" CSV
 *      endpoint (GOOGLE_TRENDS_ENABLED=true). This is a public, unauthenticated
 *      endpoint, but it is undocumented and rate-limited; it is OFF by
 *      default and must never be hammered. If Google blocks it, the adapter
 *      reports the failure honestly instead of pretending success.
 *
 * This adapter never scrapes the Trends website HTML and never bypasses
 * any access control.
 */

import { BaseAdapter, NotConfiguredError, SyncError } from './baseAdapter.js';
import { ImportPipeline } from '../parsers/importPipeline.js';

// Single-fetch timeout (ms). Google's undocumented endpoint is slow and
// rate-limited; a hung request must fail fast, never hang a sync.
const FETCH_TIMEOUT_MS = 15000;

export class GoogleTrendsAdapter extends BaseAdapter {
  constructor(options = {}) {
    super({ id: 'google-trends', name: 'Google Trends', type: 'feed', ...options });
    this.pipeline = new ImportPipeline({ store: options.store ?? null, logger: this.logger });
  }

  get liveFetchEnabled() {
    return this.env('GOOGLE_TRENDS_ENABLED', 'false').toLowerCase() === 'true';
  }

  async getStatus() {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      connected: this.liveFetchEnabled,
      status: this.liveFetchEnabled ? 'connected' : 'not-configured',
      importAvailable: true,
      liveFetchEnabled: this.liveFetchEnabled,
      lastSyncAt: null,
      message: this.liveFetchEnabled
        ? 'Google Trends live fetch of the public explore CSV endpoint is enabled (experimental, rate-limited). CSV import is also available.'
        : 'Google Trends live fetch is not configured (GOOGLE_TRENDS_ENABLED is not "true"). CSV import of Trends exports (reportType "trends") is still available.',
    };
  }

  /** Import a manually exported Trends CSV through the pipeline. */
  async importCsv({ file, fileName, userId, workspaceId, dryRun = false } = {}) {
    if (!file) throw new Error('GoogleTrendsAdapter.importCsv requires a file.');
    return this.pipeline.run({
      file,
      fileName,
      reportType: 'trends',
      source: 'google-trends',
      userId,
      workspaceId,
      dryRun,
    });
  }

  /**
   * Parse the Google Trends multiline CSV (`Week,<term>: (Worldwide)` header,
   * then `YYYY-MM-DD,<0-100>` rows) into [{ date, value }]. Parsed directly
   * here — not via the import pipeline — because the CSV's second header is
   * the term itself, not a stable column name, so the pipeline's
   * exact-variant column map cannot reliably find the interest column.
   * Rows that do not parse are skipped, never guessed.
   */
  parseInterestCsv(csvText) {
    const points = [];
    for (const line of String(csvText || '').split(/\r?\n/)) {
      const m = line.trim().match(/^(\d{4}-\d{2}-\d{2}),\s*(\d+(?:\.\d+)?)\s*$/);
      if (!m) continue;
      const date = new Date(`${m[1]}T00:00:00.000Z`);
      const value = Number(m[2]);
      if (!Number.isNaN(date.getTime()) && Number.isFinite(value)) {
        points.push({ date, value: Math.max(0, Math.min(100, value)) });
      }
    }
    return points.sort((a, b) => a.date - b.date);
  }

  async #fetchWithTimeout(url) {
    let res;
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': 'KDP-Intelligence/1.0 (experimental trends fetch)' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new SyncError(this.id, `Google Trends request timed out after ${FETCH_TIMEOUT_MS / 1000}s.`, { retryable: true });
      }
      throw new SyncError(this.id, `Google Trends request failed: ${err.message}`, { retryable: true, cause: err });
    }
    if (res.status === 429) throw new SyncError(this.id, 'Google Trends rate limit (429). Try again later.', { retryable: true });
    if (!res.ok) throw new SyncError(this.id, `Google Trends fetch failed: HTTP ${res.status}`, { retryable: res.status >= 500 });
    return res;
  }

  /**
   * Experimental: fetch interest-over-time for a term from the public
   * Trends explore endpoint. Returns the parsed series
   * ({ term, geo, timeframe, points: [{ date, value }], fetchedAt }) —
   * NOT persisted; the caller (trendsService) stores it via the Trend
   * model. Throws NotConfiguredError when live fetch is disabled and
   * SyncError on any block/rate-limit — never fabricates a trend line.
   */
  async fetchInterestOverTime(term, { geo = 'US', timeframe = 'today 12-m' } = {}) {
    if (!this.liveFetchEnabled) {
      throw new NotConfiguredError(this.id, 'Google Trends live fetch is disabled. Set GOOGLE_TRENDS_ENABLED=true to enable it, or import a Trends CSV export instead.', 'Set GOOGLE_TRENDS_ENABLED=true (experimental public-endpoint fetch) or import a Trends CSV export as reportType "trends".');
    }
    if (!term) throw new Error('fetchInterestOverTime requires a term.');
    const url = `https://trends.google.com/trends/api/explore?hl=en-US&tz=0&req=${encodeURIComponent(JSON.stringify({ comparisonItem: [{ keyword: term, geo, time: timeframe }], category: 0, property: '' }))}`;
    const res = await this.#fetchWithTimeout(url);
    const text = await res.text();
    // The explore endpoint returns )]}' + JSON. We only extract the
    // widget token needed for the CSV download.
    let json;
    try {
      json = JSON.parse(text.replace(/^\)\]\}',?\n?/, ''));
    } catch (err) {
      throw new SyncError(this.id, 'Google Trends returned an unreadable explore response.', { retryable: false, cause: err });
    }
    const widget = json?.widgets?.find((w) => w.id === 'TIMESERIES');
    if (!widget?.token) throw new SyncError(this.id, 'Google Trends returned no timeseries widget for this term.', { retryable: false });
    const csvUrl = `https://trends.google.com/trends/api/widgetdata/multiline/csv?req=${encodeURIComponent(JSON.stringify({ time: timeframe, resolution: 'WEEK', locale: 'en-US', comparisonItem: [{ geo, complexKeywordsRestriction: { keyword: [{ type: 'BROAD', value: term }] } }], requestOptions: { property: '', backend: 'IZG', category: 0 }, userCountryCode: geo }))}&token=${widget.token}&tz=0`;
    const csvRes = await this.#fetchWithTimeout(csvUrl);
    const csvText = await csvRes.text();
    const points = this.parseInterestCsv(csvText);
    return { term, geo, timeframe, points, fetchedAt: new Date().toISOString() };
  }

  async sync(options = {}) {
    if (options.file) return this.importCsv(options);
    if (options.term) return this.fetchInterestOverTime(options.term, options);
    throw new Error('GoogleTrendsAdapter.sync requires either { file } (CSV import) or { term } (experimental live fetch).');
  }
}

export default GoogleTrendsAdapter;
