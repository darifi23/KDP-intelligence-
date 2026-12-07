/**
 * KDP adapter — CSV/XLSX import as a FIRST-CLASS integration.
 *
 * Amazon KDP has no universal public API for publisher reporting, so there
 * is no "KDP API" to connect to. The integration IS the import: the user
 * downloads their reports from the KDP dashboard (Sales / Royalty / KENP)
 * and uploads them here. This adapter wraps the import pipeline and
 * presents it with the same interface as the API adapters, so the UI and
 * the scheduler can treat every source uniformly.
 *
 * SECURITY: this adapter NEVER requests, accepts, or stores an Amazon
 * password or session cookie. Any code that tries to add credential capture
 * or scraping must be rejected — see parsers/README.md.
 */

import { BaseAdapter } from './baseAdapter.js';
import { ImportPipeline } from '../parsers/importPipeline.js';

export class KdpAdapter extends BaseAdapter {
  constructor(options = {}) {
    super({ id: 'kdp', name: 'Amazon KDP (file import)', type: 'file-import', ...options });
    this.pipeline = new ImportPipeline({ store: options.store ?? null, logger: this.logger });
  }

  async getStatus() {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      // No API connection exists for KDP reporting — that is honest, not a bug.
      connected: false,
      apiConnected: false,
      status: 'file-import',
      importAvailable: true,
      lastSyncAt: null,
      message:
        'KDP has no public reporting API. Import your sales, royalty and KENP reports as CSV/XLSX files exported from the KDP dashboard. No Amazon password is ever requested.',
      supportedReportTypes: ['kdp-sales', 'kdp-royalty', 'kdp-kenp'],
      supportedFormats: ['csv', 'xlsx'],
    };
  }

  async testConnection() {
    // "Connection" for a file import = the pipeline is usable.
    return { ok: true, ...(await this.getStatus()) };
  }

  /**
   * Import a KDP report file through the pipeline.
   * @param {object} options { file, fileName, reportType?, userId?, workspaceId?, dryRun? }
   * @returns {Promise<ImportResult>} the pipeline result (preview included).
   */
  async sync(options = {}) {
    return this.importReport(options);
  }

  async importReport({ file, fileName, reportType, userId, workspaceId, dryRun = false, maxRows = 0 } = {}) {
    if (!file) throw new Error('KdpAdapter.importReport requires a file (Buffer, path, stream or CSV text).');
    const result = await this.pipeline.run({
      file,
      fileName,
      reportType,
      userId,
      workspaceId,
      dryRun,
      maxRows,
    });
    if (result.status === 'failed') {
      const first = result.errors[0];
      const err = new Error(first?.message ?? 'KDP import failed');
      err.code = first?.code ?? 'IMPORT_FAILED';
      err.importBatchId = result.importBatchId;
      err.validationReport = result.validationReport;
      throw err;
    }
    return result;
  }

  /** Preview only — stages 1-8, nothing persisted. */
  async preview({ file, fileName, reportType } = {}) {
    return this.importReport({ file, fileName, reportType, dryRun: true, maxRows: 100 });
  }
}

export default KdpAdapter;
