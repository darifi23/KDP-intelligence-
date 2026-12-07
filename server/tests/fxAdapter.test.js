import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FxAdapter } from '../src/integrations/fxAdapter.js';

const silentLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) };
}
function textResponse(text, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => { throw new Error('not json'); }, text: async () => text };
}

const ECB_XML = `<gesmes:Envelope><Cube><Cube time='2026-12-07'>
<Cube currency='USD' rate='1.0800'/><Cube currency='GBP' rate='0.8500'/>
<Cube currency='MAD' rate='10.8000'/></Cube></Cube></gesmes:Envelope>`;

describe('fxAdapter — Frankfurter host fallback + ECB + freshness', () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function frankfurterOk(rate = 10.2) {
    return jsonResponse({ date: '2026-12-07', rates: { MAD: rate } });
  }

  it('tries api.frankfurter.dev first, falls back to api.frankfurter.app on 404', async () => {
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes('frankfurter.dev')) return jsonResponse({ message: 'not found' }, 404);
      if (String(url).includes('frankfurter.app')) return frankfurterOk(10.25);
      throw new Error(`unexpected fetch: ${url}`);
    });
    const fx = new FxAdapter({ logger: silentLogger });
    const r = await fx.fetchRateFromFrankfurter({ date: '2026-12-07', base: 'USD', quote: 'MAD' });
    expect(r.rate).toBe(10.25);
    expect(r.source).toBe('frankfurter');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('frankfurter.dev');
    expect(String(fetchMock.mock.calls[1][0])).toContain('frankfurter.app');
  });

  it('falls back to ECB when both Frankfurter hosts fail', async () => {
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes('frankfurter')) return jsonResponse({ message: 'not found' }, 404);
      if (String(url).includes('ecb.europa.eu')) return textResponse(ECB_XML);
      throw new Error(`unexpected fetch: ${url}`);
    });
    const fx = new FxAdapter({ logger: silentLogger });
    const r = await fx.getRate({ date: '2026-12-07', base: 'USD', quote: 'MAD' });
    expect(r.source).toBe('ecb');
    expect(r.rate).toBeCloseTo(10.0, 5); // ECB: MAD 10.8 / USD 1.08 = 10.0
  });

  it('sync() stores only freshly fetched rates and reports how many stored', async () => {
    const saved = [];
    const store = {
      getRate: vi.fn(async () => 9.99), // stale stored rate — sync must NOT serve it
      saveRate: vi.fn(async (r) => { saved.push(r); }),
      getLatestRate: vi.fn(async () => null),
    };
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes('frankfurter.dev')) return frankfurterOk(10.2);
      throw new Error(`unexpected fetch: ${url}`);
    });
    const fx = new FxAdapter({ store, logger: silentLogger });
    const res = await fx.sync({ date: '2026-12-07', pairs: [['USD', 'MAD']] });
    expect(res.stored).toBe(1);
    expect(res.results[0].ok).toBe(true);
    expect(res.results[0].fromStore).toBe(false); // fresh fetch, not the stale store value
    expect(saved).toHaveLength(1);
    expect(saved[0].rate).toBe(10.2);
  });

  it('sync() warns and throws when 0 fresh rates are stored — never silently uses stale rates', async () => {
    const store = {
      getRate: vi.fn(async () => 9.99),
      saveRate: vi.fn(async () => {}),
      getLatestRate: vi.fn(async () => null),
    };
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes('frankfurter')) return jsonResponse({}, 404);
      if (String(url).includes('ecb.europa.eu')) return textResponse('<nope/>', 500);
      throw new Error(`unexpected fetch: ${url}`);
    });
    const fx = new FxAdapter({ store, logger: silentLogger });
    await expect(fx.sync({ date: '2026-12-07', pairs: [['USD', 'MAD'], ['EUR', 'MAD']] }))
      .rejects.toThrow(/stored 0 fresh rates/);
    expect(store.saveRate).not.toHaveBeenCalled();
    expect(silentLogger.warn).toHaveBeenCalled();
    // getRate() warns once per failed pair (Frankfurter fallback) before
    // sync() warns about 0 stored rates — any warn call must carry it.
    expect(silentLogger.warn.mock.calls.some(([msg]) => /0 fresh rates/.test(String(msg)))).toBe(true);
  });

  it('getRate() serves a stored rate without fetching (history is never overwritten by a re-fetch)', async () => {
    const store = {
      getRate: vi.fn(async () => 9.5),
      saveRate: vi.fn(async () => {}),
      getLatestRate: vi.fn(async () => null),
    };
    const fx = new FxAdapter({ store, logger: silentLogger });
    const r = await fx.getRate({ date: '2026-12-01', base: 'USD', quote: 'MAD' });
    expect(r.rate).toBe(9.5);
    expect(r.fromStore).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.saveRate).not.toHaveBeenCalled();
  });

  it('sync() with a partially failing pair still stores the good ones', async () => {
    const saved = [];
    const store = {
      getRate: vi.fn(async () => null),
      saveRate: vi.fn(async (r) => { saved.push(r); }),
      getLatestRate: vi.fn(async () => null),
    };
    fetchMock.mockImplementation(async (url) => {
      if (String(url).includes('frankfurter.dev') && String(url).includes('from=USD')) return frankfurterOk(10.2);
      if (String(url).includes('frankfurter')) return jsonResponse({}, 404);
      if (String(url).includes('ecb.europa.eu')) return textResponse('<Cube></Cube>');
      throw new Error(`unexpected fetch: ${url}`);
    });
    const fx = new FxAdapter({ store, logger: silentLogger });
    const res = await fx.sync({ date: '2026-12-07', pairs: [['USD', 'MAD'], ['GBP', 'MAD']] });
    expect(res.stored).toBe(1);
    expect(res.results.find((r) => r.base === 'USD').ok).toBe(true);
    expect(res.results.find((r) => r.base === 'GBP').ok).toBe(false);
    expect(saved).toHaveLength(1);
  });
});
