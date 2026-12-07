import { describe, it, expect } from 'vitest';
import { mapColumns, validateColumns, findDuplicates, dedupeRows } from '../src/utils/importValidation.js';

describe('import validation helpers', () => {
  it('maps aliased headers to canonical columns', () => {
    const mapping = mapColumns(['Reporting Date', 'ASIN', 'Units Sold', 'Royalty Amount']);
    expect(mapping.date).toBe('Reporting Date');
    expect(mapping.asin).toBe('ASIN');
    expect(mapping.units).toBe('Units Sold');
    expect(mapping.royalty).toBe('Royalty Amount');
  });
  it('validates required columns for sales imports', () => {
    expect(validateColumns('sales', ['date', 'asin', 'units', 'royalty']).valid).toBe(true);
    const bad = validateColumns('sales', ['date', 'asin']);
    expect(bad.valid).toBe(false);
    expect(bad.missing).toContain('units');
    expect(bad.missing).toContain('royalty');
  });
  it('detects duplicate rows by date+asin+marketplace+type', () => {
    const rows = [
      { date: '2026-01-01', asin: 'B001', marketplace: 'amazon.com', type: 'sale' },
      { date: '2026-01-01', asin: 'B001', marketplace: 'amazon.com', type: 'sale' },
      { date: '2026-01-02', asin: 'B001', marketplace: 'amazon.com', type: 'sale' },
    ];
    const dups = findDuplicates(rows);
    expect(dups).toHaveLength(1);
    expect(dups[0].index).toBe(1);
    expect(dups[0].firstIndex).toBe(0);
    expect(dedupeRows(rows)).toHaveLength(2);
  });
  it('finds no duplicates in distinct rows', () => {
    expect(findDuplicates([{ date: '2026-01-01', asin: 'B001' }, { date: '2026-01-01', asin: 'B002' }])).toHaveLength(0);
  });
});
