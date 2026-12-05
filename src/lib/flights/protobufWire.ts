/**
 * Minimal protobuf wire format (varint and length-delimited fields only) —
 * just enough to read and write Google Flights' `tfs` search parameter
 * without a dependency. Works on plain byte arrays, so it runs on the server
 * and in the browser alike.
 */

export type WireField = { field: number; wireType: 0; value: number } | { field: number; wireType: 2; bytes: Uint8Array };

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function varint(value: number): number[] {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`varint out of range: ${value}`);
  const out: number[] = [];
  let rest = value;
  do {
    let byte = rest % 128;
    rest = Math.floor(rest / 128);
    if (rest > 0) byte |= 0x80;
    out.push(byte);
  } while (rest > 0);
  return out;
}

/** Writes protobuf messages field by field, in the order given. */
export class ProtoWriter {
  private readonly bytes: number[] = [];

  varint(field: number, value: number): this {
    this.bytes.push(...varint(field * 8), ...varint(value));
    return this;
  }

  bytesField(field: number, bytes: Uint8Array): this {
    this.bytes.push(...varint(field * 8 + 2), ...varint(bytes.length), ...bytes);
    return this;
  }

  string(field: number, value: string): this {
    return this.bytesField(field, encoder.encode(value));
  }

  message(field: number, build: (writer: ProtoWriter) => void): this {
    const inner = new ProtoWriter();
    build(inner);
    return this.bytesField(field, inner.finish());
  }

  /** Re-emits a field read by decodeFields() unchanged. */
  raw(field: WireField): this {
    return field.wireType === 0 ? this.varint(field.field, field.value) : this.bytesField(field.field, field.bytes);
  }

  finish(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

/**
 * Top-level fields of one message, in wire order. Throws on anything but
 * varint and length-delimited fields or on truncated input, so unknown
 * content is never silently reinterpreted.
 */
export function decodeFields(bytes: Uint8Array): WireField[] {
  const fields: WireField[] = [];
  let pos = 0;
  const readVarint = (): number => {
    let result = 0;
    let factor = 1;
    for (;;) {
      if (pos >= bytes.length) throw new RangeError("truncated varint");
      const byte = bytes[pos++];
      result += (byte & 0x7f) * factor;
      if (!Number.isSafeInteger(result)) throw new RangeError("varint too large");
      if ((byte & 0x80) === 0) return result;
      factor *= 128;
    }
  };

  while (pos < bytes.length) {
    const key = readVarint();
    const field = Math.floor(key / 8);
    const wireType = key % 8;
    if (field === 0) throw new RangeError("invalid field number 0");
    if (wireType === 0) {
      fields.push({ field, wireType, value: readVarint() });
    } else if (wireType === 2) {
      const length = readVarint();
      if (pos + length > bytes.length) throw new RangeError("truncated field");
      fields.push({ field, wireType, bytes: bytes.subarray(pos, pos + length) });
      pos += length;
    } else {
      throw new RangeError(`unsupported wire type ${wireType}`);
    }
  }
  return fields;
}

export function decodeString(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Unpadded base64url — the alphabet Google uses in `tfs`. */
export function toBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 8) / 6));
    for (let c = 0; c < chars; c++) out += BASE64URL[(n >> (18 - 6 * c)) & 63];
  }
  return out;
}

/** Accepts base64url and standard base64, padded or not; undefined for anything else. */
export function fromBase64Url(text: string): Uint8Array | undefined {
  const clean = text.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  if (!/^[A-Za-z0-9_-]*$/.test(clean) || clean.length % 4 === 1) return undefined;
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    buffer = ((buffer << 6) | BASE64URL.indexOf(char)) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}
