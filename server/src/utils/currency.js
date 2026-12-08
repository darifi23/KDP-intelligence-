// Currency awareness for analytics totals.
//
// THE PROBLEM THIS SOLVES
// -----------------------
// Analytics services used to sum money across marketplaces into one plain
// number and the UI formatted it with whatever currency the user had
// selected in the top bar (USD by default). $100 of US royalties + €50 of
// German royalties were displayed as "$150.00" — silently mixing currencies.
//
// THE RULE (from the product spec: preserve original currencies, never
// silently overwrite history with FX):
//   - Every row keeps its original currency, always.
//   - A totals response always reports which currencies it contains
//     (`currencies`, `mixedCurrency`).
//   - When the caller passes ?currency=XXX, money is converted to XXX using
//     STORED ExchangeRate rows only (latest rate on or before each row's
//     date). No live fetch happens in a request path, and history is never
//     rewritten: conversion happens at read time, on a copy of the number.
//   - Rows whose currency has no stored rate are NOT converted and are
//     reported in `conversion.unconverted` (currency -> raw amount left out
//     of the converted total), so a converted total is never silently
//     incomplete.
//   - When no ?currency is passed, totals are raw sums (as before) and
//     `mixedCurrency: true` tells the UI to warn instead of pretending the
//     number is single-currency.

import ExchangeRate from '../models/ExchangeRate.js';
import { round2 } from './money.js';

/** Distinct upper-case currency codes present in rows with a `currency` field. */
export function collectCurrencies(rows = []) {
  const set = new Set();
  for (const r of rows) {
    if (r?.currency) set.add(String(r.currency).toUpperCase());
  }
  return [...set].sort();
}

/**
 * Load, for each (from -> to) pair, the latest stored rate on or before
 * each date that will be converted. Returns a Map keyed
 * `${from}->${to}|${yyyy-mm-dd}` -> rate (number) for the latest rate whose
 * date is <= the row date. Pairs are fetched with one query per pair.
 */
export async function loadRateMap({ fromCurrencies = [], to, dates = [] } = {}) {
  const map = new Map();
  if (!to) return map;
  const target = String(to).toUpperCase();
  // Dates may arrive as Date objects or ISO strings — normalize to yyyy-mm-dd.
  const norm = (d) => {
    if (!d) return null;
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return null;
    return dt.toISOString().slice(0, 10);
  };
  const normDates = [...new Set(dates.map(norm).filter(Boolean))].sort();
  const maxDate = normDates.length ? normDates.at(-1) : null;
  for (const fromRaw of fromCurrencies) {
    const from = String(fromRaw).toUpperCase();
    if (from === target) continue;
    const docs = await ExchangeRate.find({
      fromCurrency: from,
      toCurrency: target,
      ...(maxDate ? { date: { $lte: new Date(`${maxDate}T00:00:00.000Z`) } } : {}),
    }).sort({ date: 1 }).lean();
    // For each distinct row date, the applicable rate is the latest stored
    // rate on or before that date.
    for (const d of normDates) {
      let rate = null;
      for (const doc of docs) {
        if (doc.date.toISOString().slice(0, 10) <= d) rate = doc.rate;
        else break;
      }
      if (rate != null) map.set(`${from}->${target}|${d}`, rate);
    }
  }
  return map;
}

function dateKey(date) {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Convert one money value to `to` using a rate map from loadRateMap().
 * @returns {{ amount:number, converted:boolean, rate:number|null }}
 * Identity (same currency) always converts with rate 1.
 */
export function convertOne(amount, from, to, rateMap, date) {
  const n = Number(amount) || 0;
  if (!to) return { amount: round2(n) ?? 0, converted: false, rate: null };
  const fromCode = String(from ?? 'USD').toUpperCase();
  const target = String(to).toUpperCase();
  if (fromCode === target) return { amount: round2(n) ?? 0, converted: true, rate: 1 };
  const key = `${fromCode}->${target}|${dateKey(date)}`;
  const rate = rateMap?.get(key);
  if (rate == null) return { amount: round2(n) ?? 0, converted: false, rate: null };
  return { amount: round2(n * rate) ?? 0, converted: true, rate };
}

/**
 * Sum a list of { amount, currency, date } rows into `to` currency.
 * @returns {{ total:number, converted:boolean, unconverted:Object }}
 * `unconverted` maps currency -> raw amount that could not be converted
 * (no stored rate) and is therefore NOT included in `total`.
 */
export function sumConverted(rows = [], to, rateMap) {
  let total = 0;
  let converted = true;
  const unconverted = {};
  for (const row of rows) {
    const { amount, converted: ok } = convertOne(row.amount ?? 0, row.currency, to, rateMap, row.date);
    if (ok) total += amount;
    else {
      converted = false;
      const code = String(row.currency ?? 'USD').toUpperCase();
      unconverted[code] = round2((unconverted[code] ?? 0) + (Number(row.amount) || 0)) ?? 0;
    }
  }
  return { total: round2(total) ?? 0, converted, unconverted };
}

/**
 * Build the currency metadata block every analytics response should carry.
 * @param {Array} rows all money rows behind the totals (any shape with .currency)
 * @param {string|null} requestedCurrency the ?currency= value, if any
 * @param {object} conversion the { applied, unconverted } outcome, if conversion ran
 */
export function currencyMeta(rows = [], requestedCurrency = null, conversion = null) {
  const currencies = collectCurrencies(rows);
  return {
    currencies,
    mixedCurrency: currencies.length > 1,
    currency: requestedCurrency ? String(requestedCurrency).toUpperCase() : null,
    conversion: conversion
      ? { to: String(requestedCurrency).toUpperCase(), applied: conversion.converted, unconverted: conversion.unconverted ?? {} }
      : null,
  };
}

export default { collectCurrencies, loadRateMap, convertOne, sumConverted, currencyMeta };
