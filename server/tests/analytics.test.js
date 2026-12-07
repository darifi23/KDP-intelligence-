import { describe, it, expect } from 'vitest';
import { ctr, cpc, acos, roas, conversionRate, breakEvenAcos, netProfit, profitMargin, roi, aggregateAdMetrics } from '../src/utils/analytics.js';

describe('analytics — pure functions', () => {
  it('acos: spend/sales as %', () => {
    expect(acos(50, 200)).toBe(25);
    expect(acos(0, 200)).toBe(0);
  });
  it('acos returns null on zero sales', () => { expect(acos(50, 0)).toBeNull(); expect(acos(50, null)).toBeNull(); });
  it('roas: sales/spend', () => {
    expect(roas(200, 50)).toBe(4);
    expect(roas(100, 0)).toBeNull();
    expect(roas(0, 50)).toBe(0);
  });
  it('ctr: clicks/impressions as %', () => {
    expect(ctr(10, 1000)).toBe(1);
    expect(ctr(0, 1000)).toBe(0);
    expect(ctr(10, 0)).toBeNull();
  });
  it('cpc: spend/clicks', () => {
    expect(cpc(50, 100)).toBe(0.5);
    expect(cpc(50, 0)).toBeNull();
  });
  it('conversion rate: orders/clicks as %', () => {
    expect(conversionRate(5, 100)).toBe(5);
    expect(conversionRate(5, 0)).toBeNull();
  });
  it('break-even ACOS: royalty/price as %', () => {
    expect(breakEvenAcos(2.45, 3.5)).toBe(70);
    expect(breakEvenAcos(null, 3.5)).toBeNull();
    expect(breakEvenAcos(2.45, 0)).toBeNull();
  });
  it('net profit = finalizedRoyalties - adExpenses - otherExpenses', () => {
    expect(netProfit({ finalizedRoyalties: 1000, adExpenses: 300, otherExpenses: 100 })).toBe(600);
    expect(netProfit({ finalizedRoyalties: 100, adExpenses: 150, otherExpenses: 0 })).toBe(-50);
    expect(netProfit({})).toBe(0);
  });
  it('profit margin and ROI handle zero denominators', () => {
    expect(profitMargin(100, 1000)).toBe(10);
    expect(profitMargin(100, 0)).toBeNull();
    expect(roi(100, 200)).toBe(50);
    expect(roi(100, 0)).toBeNull();
  });
  it('aggregateAdMetrics sums and derives ratios', () => {
    const agg = aggregateAdMetrics([
      { impressions: 1000, clicks: 10, spend: 5, sales: 20, orders: 2 },
      { impressions: 1000, clicks: 10, spend: 5, sales: 20, orders: 2 },
    ]);
    expect(agg.impressions).toBe(2000);
    expect(agg.clicks).toBe(20);
    expect(agg.spend).toBe(10);
    expect(agg.acos).toBe(25);
    expect(agg.roas).toBe(4);
    expect(agg.ctr).toBe(1);
  });
  it('aggregateAdMetrics with no rows returns null ratios, not NaN', () => {
    const agg = aggregateAdMetrics([]);
    expect(agg.spend).toBe(0);
    expect(agg.acos).toBeNull();
    expect(agg.ctr).toBeNull();
  });
});
