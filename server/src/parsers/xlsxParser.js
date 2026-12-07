/**
 * XLSX parsing for KDP Intelligence (ExcelJS).
 *
 * ExcelJS is an OPTIONAL dependency: `npm install exceljs` in server/.
 * If it is not installed, parseXlsx* throws a clear, actionable error
 * instead of crashing the process — CSV import keeps working.
 *
 * Only the FIRST worksheet is read by default (KDP/Ads exports are
 * single-sheet). Pass `sheetName` / `sheetIndex` to override.
 * The first non-empty row is treated as the header row.
 */

export const XLSX_MISSING_ERROR =
  'ExcelJS is not installed. Run `npm install exceljs` in server/ to enable .xlsx imports. CSV import is unaffected.';

/** Dynamically load ExcelJS; throws a helpful error when absent. */
export async function loadExcelJs() {
  try {
    const mod = await import('exceljs');
    return mod.default ?? mod;
  } catch {
    const err = new Error(XLSX_MISSING_ERROR);
    err.code = 'XLSX_DEP_MISSING';
    throw err;
  }
}

/**
 * Parse an .xlsx buffer / file path.
 * @param {Buffer|string} input  Buffer, or a file path.
 * @param {object} options { sheetName?, sheetIndex=0, onRow?, onHeaders?, maxRows=0 }
 * @returns {Promise<{rowCount:number, headers:string[], rows:object[]}>}
 *   Rows are keyed by NORMALIZED header (see csvParser.normalizeHeader).
 */
export async function parseXlsx(input, options = {}) {
  const ExcelJS = await loadExcelJs();
  const { normalizeHeader } = await import('./csvParser.js');
  const { sheetName, sheetIndex = 0, onRow, onHeaders, maxRows = 0 } = options;

  const workbook = new ExcelJS.Workbook();
  if (Buffer.isBuffer(input)) {
    await workbook.xlsx.load(input);
  } else if (typeof input === 'string') {
    await workbook.xlsx.readFile(input);
  } else {
    throw new Error('parseXlsx: input must be a Buffer or a file path');
  }

  const worksheet = sheetName
    ? workbook.getWorksheet(sheetName)
    : workbook.worksheets[sheetIndex];
  if (!worksheet) {
    throw new Error(
      sheetName
        ? `Worksheet "${sheetName}" not found in workbook`
        : `Worksheet index ${sheetIndex} not found in workbook`,
    );
  }

  const rows = [];
  let headers = null;
  let rowCount = 0;

  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const cells = [];
    row.eachCell({ includeEmpty: true }, (cell) => {
      cells[cell.col - 1] = cellValueToString(cell.value);
    });
    // Skip leading fully-empty rows before the header.
    if (!headers) {
      if (cells.every((c) => c === '' || c == null)) return;
      headers = cells.map((c) => normalizeHeader(c));
      onHeaders?.({ headers, rawHeaders: cells });
      return;
    }
    if (maxRows && rowCount >= maxRows) return;
    const obj = { __rowNumber: row.number };
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] ?? '';
    });
    rowCount += 1;
    rows.push(obj);
    onRow?.(obj, rowCount);
  });

  return { rowCount, headers: headers ?? [], rows };
}

/** Convert an ExcelJS cell value to a plain string (dates -> ISO date). */
export function cellValueToString(value) {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    // Rich text, hyperlink, formula result, error objects.
    if (value.text != null) return String(value.text);
    if (value.result != null) return cellValueToString(value.result);
    if (value.hyperlink) return String(value.text ?? value.hyperlink ?? '');
    return '';
  }
  return String(value);
}

/** List worksheet names in a workbook without parsing rows. */
export async function listWorksheets(input) {
  const ExcelJS = await loadExcelJs();
  const workbook = new ExcelJS.Workbook();
  if (Buffer.isBuffer(input)) await workbook.xlsx.load(input);
  else await workbook.xlsx.readFile(input);
  return workbook.worksheets.map((ws) => ({ name: ws.name, rowCount: ws.rowCount }));
}

export default { parseXlsx, listWorksheets, loadExcelJs, cellValueToString };
