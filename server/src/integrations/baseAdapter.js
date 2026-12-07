/**
 * Base adapter — the common interface every integration implements.
 *
 * Honesty rule: `getStatus()` must report `connected: false` whenever the
 * integration has no valid credentials / configuration. An adapter must
 * NEVER claim to be connected when it is not, and `sync()` must fail with
 * a clear `NOT_CONFIGURED` error instead of silently returning empty data
 * (empty data that looks real is worse than an error).
 *
 * Every adapter is environment-configured: no hardcoded keys, no secrets
 * in code. Credentials come from env vars (or the workspace's encrypted
 * credential store, owned by the auth/config agent) and are never logged.
 */

export class NotConfiguredError extends Error {
  constructor(adapterId, message, setupHint) {
    super(message);
    this.name = 'NotConfiguredError';
    this.code = 'NOT_CONFIGURED';
    this.adapterId = adapterId;
    this.setupHint = setupHint ?? null;
  }
}

export class SyncError extends Error {
  constructor(adapterId, message, { cause, retryable = true } = {}) {
    super(message);
    this.name = 'SyncError';
    this.code = 'SYNC_FAILED';
    this.adapterId = adapterId;
    this.retryable = retryable;
    if (cause) this.cause = cause;
  }
}

export class BaseAdapter {
  constructor({ id, name, type, logger = console } = {}) {
    if (!id) throw new Error('BaseAdapter requires an id');
    this.id = id;
    this.name = name ?? id;
    this.type = type ?? 'unknown'; // 'file-import' | 'api' | 'feed'
    this.logger = logger;
  }

  /**
   * @returns {Promise<{id, name, type, connected:boolean, status:string,
   *   lastSyncAt:string|null, message:string, details?:object}>}
   * `status` is one of: 'connected' | 'disconnected' | 'not-configured' |
   * 'error' | 'file-import' (no credentials needed, import is the integration)
   */
  async getStatus() {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      connected: false,
      status: 'not-configured',
      lastSyncAt: null,
      message: `${this.name} is not configured.`,
    };
  }

  /** Verify the connection/credentials without syncing data. */
  async testConnection() {
    const status = await this.getStatus();
    if (!status.connected) {
      throw new NotConfiguredError(this.id, status.message, status.setupHint);
    }
    return { ok: true, ...status };
  }

  /**
   * Sync data from the source. Must throw NotConfiguredError when the
   * integration is not set up, and SyncError (retryable flag) on failure.
   * Must NEVER return fabricated data.
   */
  async sync(_options = {}) {
    throw new NotConfiguredError(this.id, `${this.name} does not implement sync().`);
  }

  /** Read a named env var without ever logging its value. */
  env(name, fallback = undefined) {
    const v = process.env[name];
    return v === undefined || v === '' ? fallback : v;
  }

  /** True when ALL named env vars are set and non-empty. */
  hasEnv(...names) {
    return names.every((n) => {
      const v = process.env[n];
      return v !== undefined && v !== '';
    });
  }
}

export default BaseAdapter;
