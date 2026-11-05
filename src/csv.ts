/**
 * CSV output for owner-only exports. Spreadsheet formula text must never execute.
 * This intentionally handles all untrusted cells even when originating in staff names.
 */
export function safeCsvCell(input: unknown): string {
  let value = String(input ?? '');
  // Leading whitespace/control characters can hide formula triggers in Excel/Sheets.
  if (/^[\s\u0000-\u001f]*[=+\-@]/u.test(value)) value = "'" + value;
  return '"' + value.replaceAll('"', '""') + '"';
}
export function makeCsv(rows: unknown[][]): string {
  return '\uFEFF' + rows.map(row => row.map(safeCsvCell).join(',')).join('\r\n') + '\r\n';
}
