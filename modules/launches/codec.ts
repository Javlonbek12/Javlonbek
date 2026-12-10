import { gunzipSync, gzipSync } from "node:zlib";

import type { ParsedMonth } from "./parse";
import { TEXT_COLUMNS, type TextColumn } from "./rules";

// One month as stored: a small JSON header (the dictionaries) and the columns as raw typed arrays
// (codes as 16-bit, the day as 8-bit, the quantity as 32-bit integers when every value is whole,
// else 64-bit floats), gzipped. A year of the real export (1,68 million rows) is about 15 MB.

export type StoredMonth = Pick<ParsedMonth, "month" | "dims" | "codes" | "day" | "qty">;

const VERSION = 1;

type Header = {
  v: number;
  month: string;
  rows: number;
  dims: Record<TextColumn, string[]>;
  // The quantity's type: "i32" or "f64".
  qty: "i32" | "f64";
};

const bytes = (array: ArrayBufferView) =>
  Buffer.from(array.buffer, array.byteOffset, array.byteLength);

export function encodeMonth(month: StoredMonth): Buffer {
  const rows = month.qty.length;
  const whole = month.qty.every((q) => Number.isInteger(q) && Math.abs(q) < 2 ** 31);
  const header: Header = {
    v: VERSION,
    month: month.month,
    rows,
    dims: month.dims,
    qty: whole ? "i32" : "f64",
  };
  const json = Buffer.from(JSON.stringify(header), "utf8");
  const length = Buffer.alloc(4);
  length.writeUInt32LE(json.length);
  return gzipSync(
    Buffer.concat([
      length,
      json,
      ...TEXT_COLUMNS.map((k) => bytes(month.codes[k])),
      bytes(month.day),
      bytes(whole ? Int32Array.from(month.qty) : month.qty),
    ]),
    { level: 6 },
  );
}

export type DecodedMonth = {
  month: string;
  rows: number;
  dims: Record<TextColumn, string[]>;
  codes: Record<TextColumn, Uint16Array>;
  day: Uint8Array;
  qty: Int32Array | Float64Array;
};

export function decodeMonth(stored: Uint8Array): DecodedMonth {
  const raw = gunzipSync(stored);
  const jsonLength = raw.readUInt32LE(0);
  const header = JSON.parse(raw.toString("utf8", 4, 4 + jsonLength)) as Header;
  if (header.v !== VERSION) throw new Error(`launches: unknown storage version ${header.v}`);
  const rows = header.rows;
  let at = 4 + jsonLength;
  // Copied out: a typed array over the buffer needs an aligned offset.
  const take = (size: number) => {
    const part = raw.buffer.slice(raw.byteOffset + at, raw.byteOffset + at + size);
    at += size;
    return part;
  };
  const codes = {} as Record<TextColumn, Uint16Array>;
  for (const key of TEXT_COLUMNS) codes[key] = new Uint16Array(take(rows * 2));
  const day = new Uint8Array(take(rows));
  const qty =
    header.qty === "i32" ? new Int32Array(take(rows * 4)) : new Float64Array(take(rows * 8));
  return { month: header.month, rows, dims: header.dims, codes, day, qty };
}
