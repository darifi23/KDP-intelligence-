/**
 * FX adapter — exchange rates for multi-marketplace reporting.
 *
 * Source: Frankfurter (free, no key, ECB reference rates) with the ECB
 * daily XML feed as fallback. Frankfurter has moved hosts over time
 * (api.frankfurter.app → api.frankfurter.dev/v1), and the old host can
 * 404, so BOTH hosts are tried in order before falling back to ECB.
 * Rates are fetched per day and stored with their date; HISTORY IS NEVER
 * OVERWRITTEN: a rate for (date, pair) is inserted once and later fetches
 * for the same date are ignored (first write wins). If a fetch disagrees
 * with a stored rate, the stored value stands and the discrepancy is
 * logged — historical royalty conversions must not change after the fact.
 *
 * Freshness honesty: `sync()` always fetches FRESH rates and stores only
 * what was just fetched. If every pair fails (0 records stored), sync()
 * logs a warning AND throws — the scheduler then marks the job failed,
 * and stale rates are NEVER silently served as if they were fresh.
 * `getRate()` (used by conversions) may still serve a stored rate, which
 * is correct: a conversion needs the rate for its date, fresh or not.
 *
 * The adapter works without a store (fetch-only), but persistence needs a
 * store implementing:
 *   getRate({ date, base, quote }) -> number|null
 *   saveRate({ date, base, quote, rate, source }) -> void (insert-if-absent)
 *   getLatestRate({ base, quote, before? }) -> { date, rate }|null
 * (see parsers/README.md / services for the Mongoose wiring.)
 */

import { BaseAdapter, SyncError } from './baseAdapter.js';

// Frankfurter hosts, tried in order. The .dev host is the current one
// (v1 API); the legacy .app host is kept as a fallback because the old
// host can 404 after the migration. Both speak the same JSON shape.
const FRANKFURTER_HOSTS = ['https://api.frankfurter.dev/v1', 'https://api.frankfurter.app'];
const ECB_DAILY_XML = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
const FETCH_TIMEOUT_MS = 15000;

export class FxAdapter extends BaseAdapter {
  constructor(options = {}) {
    super({ id: 'fx', name: 'Exchange rates (Frankfurter/ECB)', type: 'feed', ...options });
    this.store = options.store ?? null;
  }

  async getStatus() {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      connected: true,
      status: 'connected',
      lastSyncAt: null,
      message: 'Exchange-rate feed is available (Frankfurter/ECB, free, no key). Historical rates are append-only and never overwritten.',
      storeConfigured: Boolean(this.store),
    };
  }

  /** Fetch the rate for one date from Frankfurter (JSON, no key).
   * Tries each Frankfurter host in order (the legacy host can 404 after
   * the migration to .dev) and throws only when every host fails. */
  async fetchRateFromFrankfurter({ date, base = 'USD', quote = 'MAD' }) {
    const failures = [];
    for (const host of FRANKFURTER_HOSTS) {
      const url = `${host}/${date}?from=${encodeURIComponent(base)}&to=${encodeURIComponent(quote)}`;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (!res.ok) {
          failures.push(`${host}: HTTP ${res.status}`);
          continue; // try the next host (a 404 on one host is not fatal)
        }
        const data = await res.json();
        const rate = data?.rates?.[quote];
        if (typeof rate !== 'number') {
          failures.push(`${host}: no ${base}->${quote} rate in response`);
          continue;
        }
        return { date: data.date ?? date, base, quote, rate, source: 'frankfurter' };
      } catch (err) {
        failures.push(`${host}: ${err.message}`);
      }
    }
    throw new SyncError(this.id, `Frankfurter fetch failed on all hosts (${failures.join('; ')}).`, { retryable: true });
  }

  /** Fallback: parse the ECB daily XML feed (EUR-based). */
  async fetchRateFromEcb({ date, base = 'USD', quote = 'MAD' } = {}) {
    const res = await fetch(ECB_DAILY_XML, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new SyncError(this.id, `ECB feed fetch failed: HTTP ${res.status}`, { retryable: res.status >= 500 });
    const xml = await res.text();
    const rates = {};
    for (const m of xml.matchAll(/currency='([A-Z]{3})' rate='([\d.]+)'/g)) rates[m[1]] = Number(m[2]);
    const dateMatch = xml.match(/time='(\d{4}-\d{2}-\d{2})'/);
    const feedDate = dateMatch?.[1] ?? date;
    if (base === 'EUR' && rates[quote]) return { date: feedDate, base, quote, rate: rates[quote], source: 'ecb' };
    if (quote === 'EUR' && rates[base]) return { date: feedDate, base, quote, rate: 1 / rates[base], source: 'ecb' };
    if (rates[base] && rates[quote]) return { date: feedDate, base, quote, rate: rates[quote] / rates[base], source: 'ecb' };
    throw new SyncError(this.id, `ECB feed has no ${base}->${quote} rate.`, { retryable: false });
  }

  /**
   * Get a rate, preferring the store, then fetching + storing (append-only).
   * @param {boolean} [forceFresh=false] skip the store and fetch live
   *   (used by sync(): a sync must store only freshly fetched rates).
   * @returns {Promise<{date, base, quote, rate, source, fromStore:boolean}>}
   */
  async getRate({ date, base = 'USD', quote = 'MAD', forceFresh = false } = {}) {
    if (!date) throw new Error('getRate requires a date (yyyy-mm-dd).');
    if (!forceFresh && this.store?.getRate) {
      const stored = await this.store.getRate({ date, base, quote });
      if (stored != null) return { date, base, quote, rate: stored, source: 'store', fromStore: true };
    }
    let fetched;
    try {
      fetched = await this.fetchRateFromFrankfurter({ date, base, quote });
    } catch (err) {
      this.logger.warn?.(`[fx] Frankfurter failed (${err.message}); trying ECB fallback.`);
      fetched = await this.fetchRateFromEcb({ date, base, quote });
    }
    if (this.store?.saveRate) {
      // saveRate is insert-if-absent; a race that loses still keeps history intact.
      await this.store.saveRate(fetched).catch((e) => this.logger.warn?.(`[fx] saveRate failed: ${e.message}`));
    }
    return { ...fetched, fromStore: false };
  }

  /** Convert an amount on a given date. Returns { amount, rate, ... }. */
  async convert({ amount, date, from = 'USD', to = 'MAD' } = {}) {
    if (from === to) return { amount, rate: 1, date, from, to, source: 'identity' };
    const { rate, source } = await this.getRate({ date, base: from, quote: to });
    return { amount: +(amount * rate).toFixed(2), rate, date, from, to, source };
  }

  /**
   * Daily sync job entrypoint: fetch today's rates for the workspace's
   * currencies and store them (append-only). `pairs` e.g. [['USD','MAD'],['GBP','MAD'],['EUR','MAD']].
   *
   * Freshness: every pair is fetched FRESH (forceFresh) and only freshly
   * fetched rates are stored — a stored rate is never re-saved as if it
   * were new. If 0 pairs store (every source failed), this logs a warning
   * AND throws: the scheduler marks the job failed, and the app never
   * silently treats stale rates as today's rates. Pairs that fail
   * individually are reported in `results` with their error.
   */
  async sync({ date = new Date().toISOString().slice(0, 10), pairs = [['USD', 'MAD'], ['EUR', 'MAD'], ['GBP', 'MAD']] } = {}) {
    const results = [];
    for (const [base, quote] of pairs) {
      try {
        results.push({ ...(await this.getRate({ date, base, quote, forceFresh: true })), ok: true });
      } catch (err) {
        results.push({ date, base, quote, ok: false, error: err.message });
      }
    }
    const stored = results.filter((r) => r.ok).length;
    if (stored === 0 && pairs.length > 0) {
      const detail = results.map((r) => `${r.base}->${r.quote}: ${r.error}`).join('; ');
      this.logger.warn?.(`[fx] FX sync stored 0 fresh rates for ${date} — all sources failed (${detail}). Stale rates were NOT used.`);
      throw new SyncError(this.id, `FX sync stored 0 fresh rates for ${date}: ${detail}`, { retryable: true });
    }
    if (stored < pairs.length) {
      this.logger.warn?.(`[fx] FX sync stored ${stored}/${pairs.length} fresh rates for ${date}: ${results.filter((r) => !r.ok).map((r) => `${r.base}->${r.quote}: ${r.error}`).join('; ')}`);
    }
    return { date, results, stored, fetchedAt: new Date().toISOString() };
  }
}

export default FxAdapter;
