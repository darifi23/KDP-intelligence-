/**
 * Amazon Ads API adapter.
 *
 * The Amazon Ads API is a real, official API — but access requires
 * registration and approval (developer profile, client ID/secret, and a
 * refresh token obtained via OAuth with an advertising account). Until the
 * workspace owner completes that approval flow, this adapter honestly
 * reports `not-configured` and every sync call throws NotConfiguredError.
 *
 * Env vars (never hardcode, never log):
 *   AMAZON_ADS_CLIENT_ID, AMAZON_ADS_CLIENT_SECRET, AMAZON_ADS_REFRESH_TOKEN,
 *   AMAZON_ADS_PROFILE_ID (the advertising account profile to use),
 *   AMAZON_ADS_REGION (na | eu | fe, default na)
 *
 * Token endpoint: https://api.amazon.com/auth/o2/token
 * API base:       https://advertising-api.amazon.com (na)
 *                 https://advertising-api-eu.amazon.com (eu)
 *
 * Implemented surface (once configured): access-token refresh, profile
 * listing, campaign report download (v3 reports API), and mapping of the
 * downloaded report into the import pipeline's ads report types
 * (ads-campaign / ads-keyword / ads-search-term) so API data and file
 * imports land in the same tables with the same dedupe keys.
 *
 * Until approval, Ads data should be imported as CSV/XLSX files via the
 * KDP-style file import (see kdpAdapter / importPipeline).
 */

import { BaseAdapter, NotConfiguredError, SyncError } from './baseAdapter.js';

const TOKEN_URL = 'https://api.amazon.com/auth/o2/token';
const API_BASES = {
  na: 'https://advertising-api.amazon.com',
  eu: 'https://advertising-api-eu.amazon.com',
  fe: 'https://advertising-api-fe.amazon.com',
};

export class AdsAdapter extends BaseAdapter {
  constructor(options = {}) {
    super({ id: 'amazon-ads', name: 'Amazon Ads API', type: 'api', ...options });
    this._accessToken = null;
    this._tokenExpiresAt = 0;
  }

  get configured() {
    return this.hasEnv('AMAZON_ADS_CLIENT_ID', 'AMAZON_ADS_CLIENT_SECRET', 'AMAZON_ADS_REFRESH_TOKEN');
  }

  get region() {
    return (this.env('AMAZON_ADS_REGION', 'na') ?? 'na').toLowerCase();
  }

  get apiBase() {
    return API_BASES[this.region] ?? API_BASES.na;
  }

  async getStatus() {
    if (!this.configured) {
      return {
        id: this.id,
        name: this.name,
        type: this.type,
        connected: false,
        status: 'not-configured',
        lastSyncAt: null,
        message:
          'Amazon Ads API is not configured. Access requires Amazon Ads API registration and approval; set AMAZON_ADS_CLIENT_ID, AMAZON_ADS_CLIENT_SECRET and AMAZON_ADS_REFRESH_TOKEN.',
        setupHint:
          'Register at https://advertising.amazon.com/API, complete the OAuth flow for an advertising account, then set the env vars. Until then, import Ads reports as CSV/XLSX files.',
        setupUrl: 'https://advertising.amazon.com/API',
      };
    }
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      connected: true,
      status: 'connected',
      lastSyncAt: null,
      message: 'Amazon Ads API credentials are configured (connection not yet verified — run testConnection).',
      region: this.region,
      profileId: this.env('AMAZON_ADS_PROFILE_ID') ? '(set)' : '(not set)',
    };
  }

  async testConnection() {
    if (!this.configured) throw new NotConfiguredError(this.id, (await this.getStatus()).message, (await this.getStatus()).setupHint);
    const token = await this.#accessToken();
    const res = await fetch(`${this.apiBase}/v2/profiles`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Amazon-Advertising-API-ClientId': this.env('AMAZON_ADS_CLIENT_ID'),
      },
    });
    if (!res.ok) {
      throw new SyncError(this.id, `Amazon Ads API test failed: HTTP ${res.status}`, { retryable: res.status >= 500 });
    }
    const profiles = await res.json();
    return { ok: true, profileCount: Array.isArray(profiles) ? profiles.length : 0 };
  }

  /** Exchange the refresh token for a short-lived access token (cached). */
  async #accessToken() {
    if (this._accessToken && Date.now() < this._tokenExpiresAt - 60_000) return this._accessToken;
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: this.env('AMAZON_ADS_REFRESH_TOKEN'),
      client_id: this.env('AMAZON_ADS_CLIENT_ID'),
      client_secret: this.env('AMAZON_ADS_CLIENT_SECRET'),
    });
    const res = await fetch(TOKEN_URL, { method: 'POST', body });
    if (!res.ok) {
      throw new SyncError(this.id, `Amazon Ads token refresh failed: HTTP ${res.status}`, { retryable: res.status >= 500 });
    }
    const data = await res.json();
    this._accessToken = data.access_token;
    this._tokenExpiresAt = Date.now() + (data.expires_in ?? 3600) * 1000;
    return this._accessToken;
  }

  async #api(path, { method = 'GET', body = null } = {}) {
    if (!this.configured) {
      throw new NotConfiguredError(this.id, (await this.getStatus()).message);
    }
    const token = await this.#accessToken();
    const headers = {
      Authorization: `Bearer ${token}`,
      'Amazon-Advertising-API-ClientId': this.env('AMAZON_ADS_CLIENT_ID'),
      'Content-Type': 'application/json',
    };
    const profileId = this.env('AMAZON_ADS_PROFILE_ID');
    if (profileId) headers['Amazon-Advertising-API-Scope'] = profileId;
    const res = await fetch(`${this.apiBase}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      // Rate limited: hard stop, do not retry in a tight loop.
      throw new SyncError(this.id, 'Amazon Ads API rate limit (429). Back off and retry later.', { retryable: true });
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new SyncError(this.id, `Amazon Ads API ${method} ${path} failed: HTTP ${res.status} ${text.slice(0, 200)}`, { retryable: res.status >= 500 });
    }
    return res.json();
  }

  /** List advertising profiles (accounts) visible to the credentials. */
  async listProfiles() {
    return this.#api('/v2/profiles');
  }

  /**
   * Request a Sponsored Products campaign report (v3 reports API) and
   * return the report download URL when ready. The caller (syncJobs) polls
   * `getReport` and feeds the downloaded file into the import pipeline as
   * reportType 'ads-campaign' — same tables, same dedupe as file imports.
   */
  async requestCampaignReport({ startDate, endDate, metrics = null } = {}) {
    const body = {
      name: `kdp-intelligence-campaigns-${startDate}-${endDate}`,
      startDate,
      endDate,
      configuration: {
        adProduct: 'SPONSORED_PRODUCTS',
        groupBy: ['campaign'],
        columns: metrics ?? ['campaignName', 'impressions', 'clicks', 'cost', 'attributedSales14d', 'attributedOrders14d'],
        reportTypeId: 'spCampaigns',
        timeUnit: 'DAILY',
        format: 'CSV',
      },
    };
    return this.#api('/reporting/v3/reports', { method: 'POST', body });
  }

  async getReport(reportId) {
    return this.#api(`/reporting/v3/reports/${reportId}`);
  }

  async sync(_options = {}) {
    if (!this.configured) {
      throw new NotConfiguredError(this.id, (await this.getStatus()).message, (await this.getStatus()).setupHint);
    }
    // Full automatic sync is wired by jobs/syncJobs.js (request -> poll ->
    // download -> import pipeline). Direct sync() without a date range
    // would be a guess, so require the caller to be explicit.
    throw new Error(
      'AdsAdapter.sync requires an explicit date range. Use requestCampaignReport({ startDate, endDate }) ' +
      'then feed the downloaded report into the import pipeline, or use jobs/syncJobs.js.',
    );
  }
}

export default AdsAdapter;
