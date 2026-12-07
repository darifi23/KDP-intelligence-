import mongoose from 'mongoose';

// Decimal128 helpers. Money is stored as Decimal128 in MongoDB; all
// arithmetic in services goes through plain numbers via toNumber(), and
// values are written back with toDecimal128(). Never store money as float.
export function toDecimal128(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof mongoose.Types.Decimal128) return value;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw new Error(`Invalid money value: ${value}`);
  return mongoose.Types.Decimal128.fromString(n.toFixed(2));
}
export function fromDecimal128(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') { const n = Number(value); return Number.isFinite(n) ? n : null; }
  if (value && typeof value.toString === 'function') {
    const n = Number(value.toString());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
export const toNumber = fromDecimal128;
export function round2(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
// Safe division: returns null when the denominator is 0 / missing / non-finite.
export function safeDiv(numerator, denominator) {
  if (numerator === null || numerator === undefined || denominator === null || denominator === undefined) return null;
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
  return numerator / denominator;
}
export function sumMoney(values) {
  return round2(values.reduce((acc, v) => acc + (fromDecimal128(v) ?? 0), 0)) ?? 0;
}
export default { toDecimal128, fromDecimal128, toNumber, round2, safeDiv, sumMoney };
