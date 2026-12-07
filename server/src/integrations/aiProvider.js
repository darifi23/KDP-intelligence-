/**
 * AI provider layer — provider-independent LLM access.
 *
 * Env-configured, no hardcoded keys, no secrets in code or logs:
 *   AI_PROVIDER       e.g. 'openai' (only used as a label; any
 *                     OpenAI-compatible endpoint works)
 *   AI_API_BASE_URL   e.g. https://api.openai.com/v1  (required)
 *   AI_API_KEY        (required)
 *   AI_MODEL          e.g. gpt-4o-mini (default)
 *   AI_ENABLED        'true' to enable (default: enabled when key+URL set)
 *
 * The provider speaks the OpenAI-compatible `/chat/completions` shape, so
 * OpenAI, Azure OpenAI, Groq, Together, Ollama (local) etc. all work by
 * changing the base URL. When the env is missing, every call throws
 * NotConfiguredError — the analyst then falls back to its deterministic,
 * rule-based analysis (see ai/analyst.js), never to invented text.
 *
 * The LLM is ONLY ever given aggregated, anonymized app data the user
 * already owns. It is never given raw credentials, and its output is
 * treated as a draft: recommendations must still pass through the
 * analyst's validation (every recommendation needs supportingData from
 * real aggregates).
 */

import { BaseAdapter, NotConfiguredError, SyncError } from './baseAdapter.js';

export class AiProvider extends BaseAdapter {
  constructor(options = {}) {
    super({ id: 'ai-provider', name: 'AI provider (OpenAI-compatible)', type: 'api', ...options });
  }

  get configured() {
    return this.hasEnv('AI_API_KEY', 'AI_API_BASE_URL');
  }

  get enabled() {
    return this.env('AI_ENABLED', 'true').toLowerCase() !== 'false' && this.configured;
  }

  get model() {
    return this.env('AI_MODEL', 'gpt-4o-mini');
  }

  /** Request timeout in ms (env AI_TIMEOUT_MS, default 30s). */
  get timeoutMs() {
    const n = Number(this.env('AI_TIMEOUT_MS', '30000'));
    return Number.isFinite(n) && n > 0 ? n : 30000;
  }

  /** Provider label recorded on insights (env AI_PROVIDER, default 'openai'). */
  get providerLabel() {
    return this.env('AI_PROVIDER', 'openai');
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
          'No AI provider configured. Set AI_API_BASE_URL and AI_API_KEY (any OpenAI-compatible endpoint) and AI_MODEL. Rule-based analysis still works without an LLM.',
        setupHint: 'Set AI_API_BASE_URL, AI_API_KEY and optionally AI_MODEL / AI_PROVIDER in server/.env.',
      };
    }
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      connected: true,
      status: 'connected',
      lastSyncAt: null,
      message: `AI provider configured (model ${this.model}, base URL set). Key is never logged.`,
      provider: this.env('AI_PROVIDER', 'openai-compatible'),
      model: this.model,
    };
  }

  async testConnection() {
    if (!this.configured) throw new NotConfiguredError(this.id, (await this.getStatus()).message, (await this.getStatus()).setupHint);
    const res = await this.complete({
      messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
      maxTokens: 10,
    });
    return { ok: true, reply: res.text?.slice(0, 50) ?? '' };
  }

  /**
   * Chat completion against the configured OpenAI-compatible endpoint.
   * @param {object} opts { messages, temperature=0.2, maxTokens=1500, jsonMode=false }
   * @returns {Promise<{text:string, usage:object|null, model:string}>}
   */
  async complete({ messages, temperature = 0.2, maxTokens = 1500, jsonMode = false } = {}) {
    if (!this.configured) {
      throw new NotConfiguredError(this.id, (await this.getStatus()).message, (await this.getStatus()).setupHint);
    }
    if (!Array.isArray(messages) || messages.length === 0) throw new Error('complete() requires a non-empty messages array.');
    const baseUrl = this.env('AI_API_BASE_URL').replace(/\/+$/, '');
    const body = {
      model: this.model,
      messages,
      temperature,
      max_tokens: maxTokens,
    };
    if (jsonMode) body.response_format = { type: 'json_object' };
    let res;
    // Hard timeout: a hung provider must never hang an analysis request.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env('AI_API_KEY')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new SyncError(this.id, `AI provider request timed out after ${this.timeoutMs}ms.`, { retryable: true, cause: err });
      }
      throw new SyncError(this.id, `AI provider request failed: ${err.message}`, { retryable: true, cause: err });
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 429) throw new SyncError(this.id, 'AI provider rate limit (429). Back off and retry later.', { retryable: true });
    if (res.status === 401 || res.status === 403) {
      throw new SyncError(this.id, 'AI provider rejected the API key (401/403). Check AI_API_KEY.', { retryable: false });
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new SyncError(this.id, `AI provider error: HTTP ${res.status} ${text.slice(0, 200)}`, { retryable: res.status >= 500 });
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content ?? '';
    return { text, usage: data?.usage ?? null, model: data?.model ?? this.model };
  }

  /**
   * Ask the LLM to turn analyst aggregates into prose, with a hard guard:
   * the prompt contains ONLY the supplied aggregates, and the system prompt
   * forbids inventing numbers. Returns null when not configured (caller
   * falls back to rule-based text).
   */
  async summarizeAnalysis(aggregates, { maxTokens = 1200 } = {}) {
    if (!this.configured) return null;
    const system = [
      'You are the writing assistant for KDP Intelligence, an Amazon KDP analytics app.',
      'You are given ONLY aggregated sales/ads data as JSON. Rules:',
      '1. NEVER invent, estimate or round up any number that is not in the input JSON.',
      '2. If a figure is missing, say "data not available" — do not guess.',
      '3. Keep the summary short, factual, and tied to the numbers given.',
      '4. Do not mention that you are an AI model.',
    ].join('\n');
    const { text } = await this.complete({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `Summarize this KDP data in 3-6 short bullet points, then list the top 3 actions:\n${JSON.stringify(aggregates).slice(0, 8000)}` },
      ],
      temperature: 0.2,
      maxTokens,
    });
    return text;
  }

  async sync() {
    // The AI provider has nothing to "sync"; it is used on demand.
    return this.getStatus();
  }
}

export default AiProvider;
