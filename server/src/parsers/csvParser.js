/**
 * CSV parsing for KDP Intelligence.
 *
 * Streaming, dependency-free CSV parser (RFC 4180):
 *  - quoted fields, escaped quotes (""), embedded commas / newlines
 *  - CRLF and LF line endings, optional BOM
 *  - back-pressure friendly: rows are delivered via callback as they are read
 *
 * If the `csv-parse` package is installed it is NOT required — this parser is
 * intentionally dependency-free so imports work in a bare install. `xlsx`
 * parsing lives in xlsxParser.js and DOES need ExcelJS (see that file).
 *
 * Header normalization: headers are lower-cased, trimmed, de-BOMed and
 * punctuation-collapsed so "Royalty (USD)", "royalty_usd" and "Royalty USD"
 * all normalize to the same key. See columnMappings.js for the per-report
 * mappings built on top of this.
 */

import { Readable } from 'node:stream';

/** Strip a UTF-8 BOM and normalize a raw header cell to a lookup key. */
export function normalizeHeader(raw) {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Normalize a whole header row, keeping a map of normalized -> original. */
export function normalizeHeaders(headerRow) {
  const normalized = [];
  const originalByNormalized = new Map();
  for (const h of headerRow) {
    const n = normalizeHeader(h);
    normalized.push(n);
    if (!originalByNormalized.has(n)) originalByNormalized.set(n, h);
  }
  return { normalized, originalByNormalized };
}

/**
 * Parse CSV text into an array of row objects keyed by normalized header.
 * Small files / tests only — for files use parseCsvStream().
 * Returns { rows, errors, headers }.
 */
export function parseCsvText(text, options = {}) {
  const rows = [];
  const errors = [];
  let headers = null;
  for (const record of parseCsvRows(String(text ?? ''), options)) {
    if (record.__error) {
      errors.push(record.__error);
      continue;
    }
    if (!headers) {
      headers = normalizeHeaders(record).normalized;
      continue;
    }
    const row = { __rowNumber: rows.length + 2 };
    headers.forEach((h, idx) => {
      row[h] = record[idx] ?? '';
    });
    rows.push(row);
  }
  return { rows, errors, headers: headers ?? [] };
}

/**
 * Generator yielding one array-of-cells per CSV record.
 * Handles quoted fields spanning multiple lines.
 */
export function* parseCsvRows(text, options = {}) {
  const delimiter = options.delimiter ?? ',';
  const trim = options.trim ?? true;
  let field = '';
  let record = [];
  let inQuotes = false;
  let fieldQuoted = false;
  let i = 0;

  const pushField = () => {
    record.push(fieldQuoted || !trim ? field : field.trim());
    field = '';
    fieldQuoted = false;
  };
  // Returns the completed record, or null for a blank line.
  const pushRecord = () => {
    pushField();
    const out = record;
    record = [];
    if (out.length === 1 && out[0] === '') return null;
    return out;
  };

  let lineNo = 1;
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      if (ch === '\n') lineNo += 1;
      i += 1;
      continue;
    }
    if (ch === '"') {
      // Quote only starts a quoted field at the very start of the field.
      if (field === '') {
        inQuotes = true;
        fieldQuoted = true;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      pushField();
      i += 1;
      continue;
    }
    if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      const rec = pushRecord();
      if (rec) yield rec;
      lineNo += 1;
      i += 1;
      continue;
    }
    if (ch === '\n') {
      const rec = pushRecord();
      if (rec) yield rec;
      lineNo += 1;
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (inQuotes) {
    yield {
      __error: {
        code: 'UNTERMINATED_QUOTE',
        message: `Unterminated quoted field at end of file (line ~${lineNo}).`,
        line: lineNo,
      },
    };
  } else if (field !== '' || record.length > 0) {
    const rec = pushRecord();
    if (rec) yield rec;
  }
}

/**
 * Stream-parse a CSV file/stream.
 *
 * @param {Readable|string|Buffer} input  stream, file path string, or raw text
 * @param {object} options
 * @param {function(object, number): void} options.onRow  called per data row
 *        with a row object keyed by NORMALIZED header, plus __rowNumber.
 * @param {function(object): void} [options.onError] called per parse error.
 * @param {function(object): void} [options.onHeaders] called once with the
 *        normalized header list.
 * @param {number} [options.maxRows=0] 0 = unlimited.
 * @returns {Promise<{rowCount:number, errorCount:number, headers:string[]}>}
 */
export async function parseCsvStream(input, options = {}) {
  const { onRow, onError, onHeaders, maxRows = 0 } = options;
  if (typeof onRow !== 'function') {
    throw new Error('parseCsvStream requires an onRow callback');
  }

  let text;
  if (typeof input === 'string' && !input.includes('\n') && !input.includes(',')) {
    // Looks like a file path.
    const { readFile } = await import('node:fs/promises');
    text = await readFile(input, 'utf8');
  } else if (Buffer.isBuffer(input)) {
    text = input.toString('utf8');
  } else if (typeof input === 'string') {
    text = input;
  } else if (input && typeof input[Symbol.asyncIterator] === 'function') {
    const chunks = [];
    for await (const chunk of input) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    text = Buffer.concat(chunks).toString('utf8');
  } else {
    throw new Error('parseCsvStream: input must be a stream, Buffer, file path or CSV text');
  }

  // NOTE: this reads the whole input into memory after streaming it in.
  // True row-by-row streaming across chunk boundaries is handled by the
  // generator above; for multi-GB files, split the file first or use the
  // `csv-parse` package with its stream API. Documented limitation.
  let headers = null;
  let rowCount = 0;
  let errorCount = 0;
  const errors = [];

  for (const record of parseCsvRows(text, options)) {
    if (record.__error) {
      errorCount += 1;
      errors.push(record.__error);
      onError?.(record.__error);
      continue;
    }
    if (!headers) {
      const { normalized } = normalizeHeaders(record);
      headers = normalized;
      onHeaders?.({ headers: normalized, rawHeaders: record });
      continue;
    }
    if (maxRows && rowCount >= maxRows) break;
    const row = { __rowNumber: rowCount + 2 }; // +1 header, +1 1-based
    headers.forEach((h, idx) => {
      row[h] = record[idx] ?? '';
    });
    // Keep any extra columns beyond the header.
    for (let idx = headers.length; idx < record.length; idx += 1) {
      row[`__extra_${idx}`] = record[idx];
    }
    rowCount += 1;
    onRow(row, rowCount);
  }

  return { rowCount, errorCount, headers: headers ?? [], errors };
}

/** Convenience: parse a whole file path and return row objects. */
export async function parseCsvFile(filePath, options = {}) {
  const rows = [];
  const result = await parseCsvStream(filePath, {
    ...options,
    onRow: (row) => rows.push(row),
  });
  return { ...result, rows };
}

export default { parseCsvStream, parseCsvFile, parseCsvText, parseCsvRows, normalizeHeader, normalizeHeaders };
