// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.

export type EscPosReceiptLine = {
  text: string;
  align?: "left" | "center" | "right";
  bold?: boolean;
};

export type EscPosReceiptPayload = {
  storeName: string;
  address?: string;
  orderRef: string;
  lines: EscPosReceiptLine[];
  totalLabel?: string;
  footer?: string;
};

const ESC = 0x1b;
const GS = 0x1d;

function encodeText(value: string): number[] {
  return Array.from(Buffer.from(value.replace(/[^\x20-\x7E\n]/g, "?"), "ascii"));
}

function alignByte(align: EscPosReceiptLine["align"]): number {
  if (align === "center") return 1;
  if (align === "right") return 2;
  return 0;
}

export function formatEscPosReceipt(payload: EscPosReceiptPayload): Uint8Array {
  const bytes: number[] = [ESC, 0x40];
  bytes.push(ESC, 0x61, 1, ESC, 0x45, 1);
  bytes.push(...encodeText(`${payload.storeName}\n`));
  bytes.push(ESC, 0x45, 0);
  if (payload.address) bytes.push(...encodeText(`${payload.address}\n`));
  bytes.push(...encodeText(`Sale ${payload.orderRef}\n`));
  bytes.push(...encodeText("--------------------------------\n"));
  for (const line of payload.lines) {
    bytes.push(ESC, 0x61, alignByte(line.align));
    bytes.push(ESC, 0x45, line.bold ? 1 : 0);
    bytes.push(...encodeText(`${line.text}\n`));
  }
  bytes.push(ESC, 0x45, 0, ESC, 0x61, 0);
  bytes.push(...encodeText("--------------------------------\n"));
  if (payload.totalLabel) {
    bytes.push(ESC, 0x45, 1, ESC, 0x61, 2);
    bytes.push(...encodeText(`${payload.totalLabel}\n`));
    bytes.push(ESC, 0x45, 0, ESC, 0x61, 0);
  }
  if (payload.footer) bytes.push(...encodeText(`${payload.footer}\n`));
  bytes.push(...encodeText("\n\n"));
  bytes.push(GS, 0x56, 0x00);
  return Uint8Array.from(bytes);
}

export function formatEscPosDrawerKick(): Uint8Array {
  return Uint8Array.from([ESC, 0x70, 0x00, 0x19, 0xfa]);
}

export function escPosContainsInit(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === ESC && bytes[1] === 0x40;
}
