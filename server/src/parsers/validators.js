/**
 * Row validation for imported reports.
 *
 * Every row is validated independently; failures are COLLECTED, never thrown,
 * so one bad row cannot kill an import. The result is a validation report:
 *   { valid: [...], invalid: [{ row, errors: [{field, code, message}] }] }
 * Invalid rows are kept in the import job (with their raw data) so the user
 * can download an error report and fix/re-upload them.
 *
 * Value coercion lives here too: numbers ("1,234.56", "$12.50", "12,5%"),
 * money, dates (ISO, US, EU, "Jan 5 2026", Excel serials) and percentages.
 */

import { fieldType } from './columnMappings.js';

export const ERROR_CODES = {
  REQUIRED: 'REQUIRED',
  INVALID_NUMBER: 'INVALID_NUMBER',
  INVALID_DATE: 'INVALID_DATE',
  INVALID_CURRENCY: 'INVALID_CURRENCY',
  OUT_OF_RANGE: 'OUT_OF_RANGE',
  UNKNOWN_VALUE: 'UNKNOWN_VALUE',
};

/** Parse a loose number: strips currency symbols, thousands separators, %. */
export function parseNumber(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let s = String(raw).trim();
  if (s === '' || s === '-' || s === '—') return null;
  const isPercent = s.endsWith('%');
  s = s.replace(/[%$€£¥]/g, '').trim();
  // "1.234,56" (EU) vs "1,234.56" (US): if both separators present, the
  // LAST one is the decimal separator.
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    // Single comma: decimal comma only when it looks like ",dd" at the end.
    s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  }
  s = s.replace(/\s+/g, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return isPercent ? n : n;
}

/** Parse a loose date into ISO yyyy-mm-dd, or null. Accepts Excel serials. */
export function parseDate(raw) {
  if (raw == null || raw === '') return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw.toISOString().slice(0, 10);
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    // Excel serial date (days since 1899-12-30, ignoring the 1900 leap bug).
    const d = new Date(Date.UTC(1899, 11, 30) + raw * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10); // ISO
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    let [, a, b, y] = m;
    if (y.length === 2) y = `20${y}`;
    // Ambiguous d/m vs m/d: assume d/m when first part > 12, else m/d
    // (KDP US exports are m/d/y; EU exports are d/m/y). Record the
    // assumption in the caller via parseDateWithAssumption if it matters.
    const first = Number(a);
    const second = Number(b);
    const day = first > 12 ? first : second;
    const month = first > 12 ? second : first;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

/** Normalize a currency code; returns uppercase 3-letter code or null. */
export function parseCurrency(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(s)) return s;
  const symbols = { $: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY' };
  return symbols[s] ?? null;
}

/**
 * Validate + coerce one mapped row.
 * @returns {{ valid:boolean, value:object, errors:Array }}
 * `value` holds coerced fields (numbers as numbers, dates as ISO strings)
 * plus `_raw` (original mapped row) for traceability.
 */
export function validateRow(mappedRow, reportType, options = {}) {
  const errors = [];
  const value = { _raw: mappedRow.__raw ?? mappedRow };
  const required = options.required ?? [];
  const def = { ...mappedRow };
  delete def.__raw;
  delete def.__rowNumber;

  for (const [field, raw] of Object.entries(def)) {
    const type = fieldType(reportType, field);
    const isEmpty = raw == null || String(raw).trim() === '';
    if (isEmpty) {
      if (required.includes(field)) {
        errors.push({ field, code: ERROR_CODES.REQUIRED, message: `Missing required value for "${field}".` });
      }
      value[field] = null;
      continue;
    }
    if (type === 'number' || type === 'money') {
      const n = parseNumber(raw);
      if (n === null) {
        errors.push({ field, code: ERROR_CODES.INVALID_NUMBER, message: `Could not parse "${raw}" as a number for "${field}".` });
        value[field] = null;
      } else {
        value[field] = n;
      }
    } else if (type === 'date') {
      const d = parseDate(raw);
      if (d === null) {
        errors.push({ field, code: ERROR_CODES.INVALID_DATE, message: `Could not parse "${raw}" as a date for "${field}".` });
        value[field] = null;
      } else {
        value[field] = d;
      }
    } else {
      value[field] = String(raw).trim();
    }
  }

  // Cross-field sanity checks.
  if (value.unitsSold != null && value.unitsSold < 0) {
    errors.push({ field: 'unitsSold', code: ERROR_CODES.OUT_OF_RANGE, message: 'unitsSold cannot be negative.' });
  }
  if (value.spend != null && value.sales != null && value.spend < 0) {
    errors.push({ field: 'spend', code: ERROR_CODES.OUT_OF_RANGE, message: 'spend cannot be negative.' });
  }
  if (value.currency && !/^[A-Z]{3}$/.test(value.currency)) {
    const c = parseCurrency(value.currency);
    if (c) value.currency = c;
    else errors.push({ field: 'currency', code: ERROR_CODES.INVALID_CURRENCY, message: `Unrecognized currency "${value.currency}".` });
  }

  // Expense rows: the category must match the Expense model enum, or the
  // row is invalid and reported on the ImportJob (never silently stored
  // under a wrong category).
  if (reportType === 'expenses' && value.category) {
    const allowed = ['ads', 'cover', 'editing', 'formatting', 'tools', 'tax', 'other'];
    const cat = String(value.category).toLowerCase();
    if (!allowed.includes(cat)) {
      errors.push({ field: 'category', code: ERROR_CODES.UNKNOWN_VALUE, message: `Unknown expense category "${value.category}". Allowed: ${allowed.join(', ')}.` });
    } else {
      value.category = cat;
    }
  }
  if (reportType === 'expenses' && value.amount != null && value.amount < 0) {
    errors.push({ field: 'amount', code: ERROR_CODES.OUT_OF_RANGE, message: 'Expense amount cannot be negative.' });
  }

  return { valid: errors.length === 0, value, errors };
}

/**
 * Validate a batch of mapped rows, collecting errors per row.
 * @returns {{ valid:Array, invalid:Array<{rowNumber, raw, errors}>, summary }}
 */
export function validateRows(mappedRows, reportType, options = {}) {
  const valid = [];
  const invalid = [];
  for (const row of mappedRows) {
    const result = validateRow(row, reportType, options);
    if (result.valid) valid.push(result.value);
    else invalid.push({ rowNumber: row.__rowNumber ?? null, raw: row.__raw ?? row, errors: result.errors });
  }
  return {
    valid,
    invalid,
    summary: {
      total: mappedRows.length,
      valid: valid.length,
      invalid: invalid.length,
      errorsByCode: invalid.flatMap((r) => r.errors).reduce((acc, e) => {
        acc[e.code] = (acc[e.code] ?? 0) + 1;
        return acc;
      }, {}),
    },
  };
}

export default { validateRow, validateRows, parseNumber, parseDate, parseCurrency, ERROR_CODES };
