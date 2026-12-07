/**
 * Integrations registry — one place to list, look up and check every source.
 *
 * Usage:
 *   import { getAdapter, listAdapters, getAllStatuses } from '../integrations/index.js';
 *   const kdp = getAdapter('kdp', { store });
 *   const statuses = await getAllStatuses({ store });
 */

import { KdpAdapter } from './kdpAdapter.js';
import { AdsAdapter } from './adsAdapter.js';
import { GoogleTrendsAdapter } from './googleTrendsAdapter.js';
import { RedditAdapter } from './redditAdapter.js';
import { FxAdapter } from './fxAdapter.js';
import { AiProvider } from './aiProvider.js';
import { BaseAdapter, NotConfiguredError, SyncError } from './baseAdapter.js';

export { BaseAdapter, NotConfiguredError, SyncError };
export { KdpAdapter } from './kdpAdapter.js';
export { AdsAdapter } from './adsAdapter.js';
export { GoogleTrendsAdapter } from './googleTrendsAdapter.js';
export { RedditAdapter } from './redditAdapter.js';
export { FxAdapter } from './fxAdapter.js';
export { AiProvider } from './aiProvider.js';

/** Adapter constructors, keyed by registry id. */
export const ADAPTERS = {
  kdp: KdpAdapter,
  'amazon-ads': AdsAdapter,
  'google-trends': GoogleTrendsAdapter,
  reddit: RedditAdapter,
  fx: FxAdapter,
  'ai-provider': AiProvider,
};

export const ADAPTER_IDS = Object.keys(ADAPTERS);

/**
 * Get an adapter instance by id. `options.store` is passed through to
 * adapters that persist data (kdp, trends, fx).
 */
export function getAdapter(id, options = {}) {
  const Ctor = ADAPTERS[id];
  if (!Ctor) throw new Error(`Unknown integration: ${id}. Known: ${ADAPTER_IDS.join(', ')}`);
  return new Ctor(options);
}

/** Instantiate every adapter (cheap; no network calls). */
export function listAdapters(options = {}) {
  return ADAPTER_IDS.map((id) => getAdapter(id, options));
}

/** Honest status for every integration (never claims a connection it lacks). */
export async function getAllStatuses(options = {}) {
  const results = [];
  for (const adapter of listAdapters(options)) {
    try {
      results.push(await adapter.getStatus());
    } catch (err) {
      results.push({
        id: adapter.id,
        name: adapter.name,
        type: adapter.type,
        connected: false,
        status: 'error',
        lastSyncAt: null,
        message: `Status check failed: ${err.message}`,
      });
    }
  }
  return results;
}

export default { ADAPTERS, ADAPTER_IDS, getAdapter, listAdapters, getAllStatuses };
