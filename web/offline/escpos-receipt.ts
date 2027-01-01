import { desktopBridge, isTauriDesktopRuntime } from './tauri-bridge.js';

export interface EscPosReceiptLine {
  name: string;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
}

export interface EscPosReceiptInput {
  shopName: string;
  shopPhone?: string | null;
  shopAddress?: string | null;
  localReceiptNo: string;
  createdAtIso: string;
  cashierName?: string | null;
  customerName?: string | null;
  paymentType: 'CASH_SALE' | 'DUE_SALE';
  items: EscPosReceiptLine[];
  subtotalMinor: number;
  discountMinor: number;
  totalMinor: number;
  paidMinor: number;
  dueMinor: number;
  paperWidthChars?: 32 | 48;
  isOfflineQueued?: boolean;
}

const ESC = 0x1b;
const GS = 0x1d;

function formatMoneyMinor(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}BDT ${whole}.${frac}`;
}

function padTwoCol(left: string, right: string, width: number): string {
  const cleanLeft = left.replace(/[^\x20-\x7e]/g, '?');
  const cleanRight = right.replace(/[^\x20-\x7e]/g, '?');
  if (cleanLeft.length + cleanRight.length + 1 >= width) {
    const maxLeft = Math.max(4, width - cleanRight.length - 1);
    return `${cleanLeft.slice(0, maxLeft)} ${cleanRight}`;
  }
  const spaces = width - cleanLeft.length - cleanRight.length;
  return `${cleanLeft}${' '.repeat(spaces)}${cleanRight}`;
}

/**
 * Generates raw ESC/POS bytes for 58mm (32 chars) or 80mm (48 chars) thermal printers.
 * Always marks offline receipts as ordinary non-fiscal receipts (never claims NBR/EFD status).
 */
export function buildEscPosReceiptBytes(input: EscPosReceiptInput): Uint8Array {
  const width = input.paperWidthChars ?? 32;
  const divider = '-'.repeat(width);
  const encoder = new TextEncoder();
  const chunks: number[] = [];

  const pushBytes = (...bytes: number[]) => {
    for (const b of bytes) chunks.push(b);
  };
  const pushLine = (text: string) => {
    const asciiSafe = text.replace(/[^\x20-\x7e]/g, '?');
    for (const b of encoder.encode(`${asciiSafe}\n`)) {
      chunks.push(b);
    }
  };

  // Initialize printer
  pushBytes(ESC, 0x40);
  // Center align + Bold on for shop header
  pushBytes(ESC, 0x61, 0x01, ESC, 0x45, 0x01);
  pushLine(input.shopName.trim() || 'OZZYL POS');
  pushBytes(ESC, 0x45, 0x00);
  if (input.shopAddress) pushLine(input.shopAddress.trim());
  if (input.shopPhone) pushLine(`Tel: ${input.shopPhone.trim()}`);
  pushLine(divider);

  // Left align metadata
  pushBytes(ESC, 0x61, 0x00);
  pushLine(`Receipt: ${input.localReceiptNo}`);
  pushLine(`Date: ${input.createdAtIso.slice(0, 19).replace('T', ' ')}`);
  if (input.cashierName) pushLine(`Cashier: ${input.cashierName}`);
  if (input.customerName) pushLine(`Customer: ${input.customerName}`);
  pushLine(`Mode: ${input.paymentType === 'DUE_SALE' ? 'DUE SALE' : 'CASH SALE'}`);
  pushLine(divider);

  for (const item of input.items) {
    pushLine(item.name.slice(0, width));
    const qtyText = `${item.quantity} x ${formatMoneyMinor(item.unitPriceMinor)}`;
    const totalText = formatMoneyMinor(item.lineTotalMinor);
    pushLine(padTwoCol(`  ${qtyText}`, totalText, width));
  }

  pushLine(divider);
  pushLine(padTwoCol('Subtotal', formatMoneyMinor(input.subtotalMinor), width));
  if (input.discountMinor > 0) {
    pushLine(padTwoCol('Discount', `-${formatMoneyMinor(input.discountMinor)}`, width));
  }
  pushBytes(ESC, 0x45, 0x01);
  pushLine(padTwoCol('TOTAL', formatMoneyMinor(input.totalMinor), width));
  pushBytes(ESC, 0x45, 0x00);
  pushLine(padTwoCol('Paid', formatMoneyMinor(input.paidMinor), width));
  if (input.dueMinor > 0) {
    pushLine(padTwoCol('Due Balance', formatMoneyMinor(input.dueMinor), width));
  }
  pushLine(divider);

  // Center footer — never claim NBR/EFD fiscal status on ordinary/offline receipts
  pushBytes(ESC, 0x61, 0x01);
  if (input.isOfflineQueued) {
    pushLine('OFFLINE RECEIPT - PENDING SYNC');
  }
  pushLine('Ordinary Receipt (Non-Fiscal)');
  pushLine('Thank you for shopping!');
  pushLine('');
  pushLine('');

  // Partial paper cut (GS V 66 0)
  pushBytes(GS, 0x56, 0x42, 0x00);

  return new Uint8Array(chunks);
}

export function encodeEscPosBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export async function printThermalReceiptViaDesktop(
  receipt: EscPosReceiptInput,
  options: {
    printerName?: string;
    networkHost?: string;
    networkPort?: number;
    openCashDrawer?: boolean;
  } = {},
): Promise<{ ok: boolean; bytesWritten: number }> {
  if (!isTauriDesktopRuntime()) {
    throw new Error('TAURI_DESKTOP_PRINT_UNAVAILABLE');
  }
  const bytes = buildEscPosReceiptBytes(receipt);
  return desktopBridge.printEscPosRaw({
    printerName: options.printerName,
    networkHost: options.networkHost,
    networkPort: options.networkPort,
    rawBase64: encodeEscPosBase64(bytes),
    openCashDrawer: options.openCashDrawer ?? receipt.paymentType === 'CASH_SALE',
  });
}
