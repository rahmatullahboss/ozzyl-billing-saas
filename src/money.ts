// Amounts are integer poisha and quantities have at most 3 decimal places.
export type BillLine = { description: string; quantity: string; unitPriceMinor: number };
export type ComputedLine = BillLine & { lineTotalMinor: number };

export function quantityMills(quantity: string): bigint {
  if (!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(quantity)) throw new Error('INVALID_QUANTITY');
  const [whole, decimal = ''] = quantity.split('.');
  const mills = BigInt(whole) * 1000n + BigInt(decimal.padEnd(3, '0') || '0');
  if (mills <= 0n) throw new Error('INVALID_QUANTITY');
  return mills;
}
export function calculateLines(lines: BillLine[]): { lines: ComputedLine[]; totalMinor: number } {
  if (lines.length < 1 || lines.length > 50) throw new Error('INVALID_LINES');
  let sum = 0n;
  const calculated = lines.map((line) => {
    const description = line.description.trim();
    if (!description || description.length > 200) throw new Error('INVALID_DESCRIPTION');
    if (!Number.isSafeInteger(line.unitPriceMinor) || line.unitPriceMinor < 0 || line.unitPriceMinor > 100_000_000_00) throw new Error('INVALID_PRICE');
    const lineTotal = (quantityMills(line.quantity) * BigInt(line.unitPriceMinor) + 500n) / 1000n;
    sum += lineTotal;
    if (lineTotal > BigInt(Number.MAX_SAFE_INTEGER) || sum > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('AMOUNT_OVERFLOW');
    return { description, quantity: line.quantity, unitPriceMinor: line.unitPriceMinor, lineTotalMinor: Number(lineTotal) };
  });
  return { lines: calculated, totalMinor: Number(sum) };
}
export function takaToMinor(text: string): number {
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(text.trim())) throw new Error('INVALID_TAKA');
  const [whole, fraction = ''] = text.trim().split('.');
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2,'0') || '0');
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('AMOUNT_OVERFLOW');
  return Number(minor);
}
export function formatBDT(minor: number) {
  return '৳' + (minor / 100).toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
