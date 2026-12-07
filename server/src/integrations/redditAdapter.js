/**
 * Reddit adapter — public subreddit search for market / niche research.
 *
 * Uses Reddit's public JSON endpoints (no auth, no credentials) with a
 * descriptive User-Agent. These endpoints are rate-limited and may return
 * 429; the adapter backs off and reports the failure honestly.
 *
 * Env: REDDIT_USER_AGENT (default 'KDP-Intelligence/1.0'), REDDIT_ENABLED
 * (default true — public data only; set false to disable).
 *
 * Use cases: what readers in r/selfpublish, r/writing, r/kindle etc. are
 * asking about; niche demand signals that feed the opportunity scorer.
 * NEVER used to post, vote, or scrape private data.
 */

import { BaseAdapter, SyncError } from './baseAdapter.js';

const DEFAULT_UA = 'KDP-Intelligence/1.0 (market research; contact via app settings)';
const FETCH_TIMEOUT_MS = 15000;

export class RedditAdapter extends BaseAdapter {
  constructor(options = {}) {
    super({ id: 'reddit', name: 'Reddit (public search)', type: 'feed', ...options });
  }

  get enabled() {
    return this.env('REDDIT_ENABLED', 'true').toLowerCase() !== 'false';
  }

  async getStatus() {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      connected: this.enabled,
      status: this.enabled ? 'connected' : 'not-configured',
      lastSyncAt: null,
      message: this.enabled
        ? 'Reddit public search is available (no credentials needed, rate-limited).'
        : 'Reddit adapter disabled via REDDIT_ENABLED=false.',
    };
  }

  async #getJson(url) {
    if (!this.enabled) throw new SyncError(this.id, 'Reddit adapter is disabled (REDDIT_ENABLED=false).', { retryable: false });
    let res;
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': this.env('REDDIT_USER_AGENT', DEFAULT_UA), Accept: 'application/json' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new SyncError(this.id, `Reddit request timed out after ${FETCH_TIMEOUT_MS / 1000}s.`, { retryable: true });
      }
      throw new SyncError(this.id, `Reddit request failed: ${err.message}`, { retryable: true, cause: err });
    }
    if (res.status === 429) throw new SyncError(this.id, 'Reddit rate limit (429). Back off and retry later.', { retryable: true });
    if (!res.ok) throw new SyncError(this.id, `Reddit request failed: HTTP ${res.status}`, { retryable: res.status >= 500 });
    return res.json();
  }

  /**
   * Search posts in a subreddit.
   * @returns {Array<{id,title,url,score,comments,createdAt,subreddit,author}>}
   */
  async searchSubreddit(subreddit, query, { limit = 25, sort = 'relevance', timeframe = 'month' } = {}) {
    if (!subreddit || !query) throw new Error('searchSubreddit requires a subreddit and a query.');
    const url = `https://www.reddit.com/r/${encodeURIComponent(subreddit)}/search.json` +
      `?q=${encodeURIComponent(query)}&restrict_sr=1&sort=${sort}&t=${timeframe}&limit=${Math.min(limit, 100)}`;
    const data = await this.#getJson(url);
    return (data?.data?.children ?? []).map((c) => ({
      id: c.data.id,
      title: c.data.title,
      url: `https://www.reddit.com${c.data.permalink}`,
      score: c.data.score,
      comments: c.data.num_comments,
      createdAt: c.data.created_utc ? new Date(c.data.created_utc * 1000).toISOString() : null,
      subreddit: c.data.subreddit,
      author: c.data.author,
      selftext: (c.data.selftext ?? '').slice(0, 500),
    }));
  }

  /** Top posts of a subreddit (signal scan, e.g. what a niche is discussing). */
  async topPosts(subreddit, { limit = 25, timeframe = 'week' } = {}) {
    if (!subreddit) throw new Error('topPosts requires a subreddit.');
    const url = `https://www.reddit.com/r/${encodeURIComponent(subreddit)}/top.json?t=${timeframe}&limit=${Math.min(limit, 100)}`;
    const data = await this.#getJson(url);
    return (data?.data?.children ?? []).map((c) => ({
      id: c.data.id,
      title: c.data.title,
      url: `https://www.reddit.com${c.data.permalink}`,
      score: c.data.score,
      comments: c.data.num_comments,
      createdAt: c.data.created_utc ? new Date(c.data.created_utc * 1000).toISOString() : null,
      subreddit: c.data.subreddit,
    }));
  }

  /**
   * Lightweight demand signal for a term across a list of subreddits:
   * counts of matching posts + total engagement in the last `timeframe`.
   * This is a SIGNAL for the opportunity scorer, not a volume estimate —
   * Reddit counts are never presented as search volume.
   */
  async demandSignal(term, subreddits = ['selfpublish', 'writing', 'kindle'], options = {}) {
    const perSubreddit = [];
    for (const sub of subreddits) {
      try {
        const posts = await this.searchSubreddit(sub, term, { limit: 25, ...options });
        perSubreddit.push({
          subreddit: sub,
          postCount: posts.length,
          totalScore: posts.reduce((s, p) => s + (p.score ?? 0), 0),
          totalComments: posts.reduce((s, p) => s + (p.comments ?? 0), 0),
          topPosts: posts.slice(0, 5),
        });
      } catch (err) {
        perSubreddit.push({ subreddit: sub, error: err.message });
      }
    }
    return { term, perSubreddit, fetchedAt: new Date().toISOString() };
  }

  async sync(options = {}) {
    if (options.term) return this.demandSignal(options.term, options.subreddits, options);
    throw new Error('RedditAdapter.sync requires { term } (demand signal) — see demandSignal().');
  }
}

export default RedditAdapter;
