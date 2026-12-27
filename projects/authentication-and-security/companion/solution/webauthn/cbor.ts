// Checkpoint 6: a minimal CBOR (RFC 8949) decoder and encoder, enough for WebAuthn attestation objects
// and COSE keys: unsigned and negative integers, byte and text strings, arrays, maps, true, false, null.
// Definite lengths only. Given code: the checkpoint's work is in webauthn.ts.

export type Cbor = number | Uint8Array | string | Cbor[] | Map<Cbor, Cbor> | boolean | null;

/** Decodes one item starting at offset and returns it with the offset just after it. */
export function decodeCbor(bytes: Uint8Array, offset = 0): { value: Cbor; end: number } {
  let pos = offset;
  const need = (n: number) => { if (pos + n > bytes.length) throw new Error('CBOR: truncated'); };
  const readLength = (info: number): number => {
    if (info < 24) return info;
    const size = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : 0;
    if (!size) throw new Error(`CBOR: unsupported length encoding ${info}`);
    need(size);
    let n = 0;
    for (let i = 0; i < size; i += 1) n = n * 256 + bytes[pos + i];
    pos += size;
    return n;
  };
  need(1);
  const initial = bytes[pos++];
  const major = initial >> 5;
  const info = initial & 31;
  switch (major) {
    case 0: return { value: readLength(info), end: pos };
    case 1: return { value: -1 - readLength(info), end: pos };
    case 2: case 3: {
      const len = readLength(info); need(len);
      const chunk = bytes.slice(pos, pos + len); pos += len;
      return { value: major === 2 ? chunk : new TextDecoder().decode(chunk), end: pos };
    }
    case 4: {
      const len = readLength(info); const arr: Cbor[] = [];
      for (let i = 0; i < len; i += 1) { const r = decodeCbor(bytes, pos); arr.push(r.value); pos = r.end; }
      return { value: arr, end: pos };
    }
    case 5: {
      const len = readLength(info); const map = new Map<Cbor, Cbor>();
      for (let i = 0; i < len; i += 1) {
        const k = decodeCbor(bytes, pos); const v = decodeCbor(bytes, k.end);
        map.set(k.value, v.value); pos = v.end;
      }
      return { value: map, end: pos };
    }
    case 7:
      if (info === 20) return { value: false, end: pos };
      if (info === 21) return { value: true, end: pos };
      if (info === 22) return { value: null, end: pos };
      throw new Error(`CBOR: unsupported simple value ${info}`);
    default: throw new Error(`CBOR: unsupported major type ${major}`);
  }
}

/** Decodes a whole buffer and refuses trailing bytes. */
export function decodeCborAll(bytes: Uint8Array): Cbor {
  const { value, end } = decodeCbor(bytes, 0);
  if (end !== bytes.length) throw new Error('CBOR: trailing bytes');
  return value;
}

function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n];
  if (n < 256) return [(major << 5) | 24, n];
  if (n < 65536) return [(major << 5) | 25, n >> 8, n & 255];
  return [(major << 5) | 26, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Encodes in the order given (WebAuthn's canonical ordering is the caller's job). Used by the software authenticator. */
export function encodeCbor(v: Cbor): Uint8Array {
  const out: number[] = [];
  const put = (x: Cbor) => {
    if (typeof x === 'number') { if (x >= 0) out.push(...head(0, x)); else out.push(...head(1, -1 - x)); }
    else if (x instanceof Uint8Array) { out.push(...head(2, x.length), ...x); }
    else if (typeof x === 'string') { const b = new TextEncoder().encode(x); out.push(...head(3, b.length), ...b); }
    else if (Array.isArray(x)) { out.push(...head(4, x.length)); x.forEach(put); }
    else if (x instanceof Map) { out.push(...head(5, x.size)); for (const [k, val] of x) { put(k); put(val); } }
    else if (x === true) out.push(0xf5);
    else if (x === false) out.push(0xf4);
    else out.push(0xf6);
  };
  put(v);
  return Uint8Array.from(out);
}
