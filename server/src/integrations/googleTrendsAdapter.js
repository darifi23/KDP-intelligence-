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

import { BaseAdapter, SyncError } from './baseAdapter.js';
import { ImportPipeline } from '../parsers/importPipeline.js';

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
      connected: false,
      status: 'file-import',
      importAvailable: true,
      liveFetchEnabled: this.liveFetchEnabled,
      lastSyncAt: null,
      message:
        'Google Trends has no official API. Import Trends CSV exports (interest over time) as reportType "trends". ' +
        (this.liveFetchEnabled
          ? 'Live fetch of the public explore CSV endpoint is enabled (experimental, rate-limited).'
          : 'Live fetch is disabled by default (GOOGLE_TRENDS_ENABLED=true to enable the experimental public-endpoint fetch).'),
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
   * Experimental: fetch interest-over-time CSV for a term from the public
   * Trends explore endpoint. Returns parsed rows (not persisted). Throws
   * SyncError on any block/rate-limit — never fabricates a trend line.
   */
  async fetchInterestOverTime(term, { geo = 'US', timeframe = 'today 12-m' } = {}) {
    if (!this.liveFetchEnabled) {
      throw new SyncError(this.id, 'Google Trends live fetch is disabled. Set GOOGLE_TRENDS_ENABLED=true to enable it, or import a Trends CSV export instead.', { retryable: false });
    }
    if (!term) throw new Error('fetchInterestOverTime requires a term.');
    const url = `https://trends.google.com/trends/api/explore?hl=en-US&tz=0&req=${encodeURIComponent(JSON.stringify({ comparisonItem: [{ keyword: term, geo, time: timeframe }], category: 0, property: '' }))}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'KDP-Intelligence/1.0 (experimental trends fetch)' } });
    if (res.status === 429) throw new SyncError(this.id, 'Google Trends rate limit (429). Try again later.', { retryable: true });
    if (!res.ok) throw new SyncError(this.id, `Google Trends fetch failed: HTTP ${res.status}`, { retryable: res.status >= 500 });
    const text = await res.text();
    // The explore endpoint returns )]}' + JSON. We only extract the
    // widget token needed for the CSV download; full parsing of the
    // timeline is done from the CSV endpoint below.
    const json = JSON.parse(text.replace(/^\)\]\}',?\n?/, ''));
    const widget = json?.widgets?.find((w) => w.id === 'TIMESERIES');
    if (!widget?.token) throw new SyncError(this.id, 'Google Trends returned no timeseries widget for this term.', { retryable: false });
    const csvUrl = `https://trends.google.com/trends/api/widgetdata/multiline/csv?req=${encodeURIComponent(JSON.stringify({ time: timeframe, resolution: 'WEEK', locale: 'en-US', comparisonItem: [{ geo, complexKeywordsRestriction: { keyword: [{ type: 'BROAD', value: term }] } }], requestOptions: { property: '', backend: 'IZG', category: 0 }, userCountryCode: geo }))}&token=${widget.token}&tz=0`;
    const csvRes = await fetch(csvUrl, { headers: { 'User-Agent': 'KDP-Intelligence/1.0 (experimental trends fetch)' } });
    if (!csvRes.ok) throw new SyncError(this.id, `Google Trends CSV fetch failed: HTTP ${csvRes.status}`, { retryable: csvRes.status >= 500 });
    const csvText = await csvRes.text();
    const result = await this.pipeline.run({
      file: csvText,
      fileName: `trends-${term}.csv`,
      reportType: 'trends',
      source: 'google-trends',
      dryRun: true,
    });
    return { term, geo, timeframe, preview: result.preview, validationReport: result.validationReport };
  }

  async sync(options = {}) {
    if (options.file) return this.importCsv(options);
    if (options.term) return this.fetchInterestOverTime(options.term, options);
    throw new Error('GoogleTrendsAdapter.sync requires either { file } (CSV import) or { term } (experimental live fetch).');
  }
}

export default GoogleTrendsAdapter;
