// A small non-cryptographic hash: FNV-1a, then a mixing step so that similar
// strings land far apart. The seed gives independent variants.
export function hash32(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export class BloomFilter {
  private readonly bits: Uint8Array;
  readonly size: number;        // m: number of bits
  readonly hashes: number;      // k: bits set per item

  constructor(expectedItems: number, falsePositiveRate: number) {
    this.size = Math.ceil(-expectedItems * Math.log(falsePositiveRate) / (Math.LN2 * Math.LN2));
    this.hashes = Math.max(1, Math.round((this.size / expectedItems) * Math.LN2));
    this.bits = new Uint8Array(Math.ceil(this.size / 8));
  }

  // Two real hashes are enough: position i is h1 + i * h2.
  private positions(item: string): number[] {
    const h1 = hash32(item, 0);
    const h2 = (hash32(item, 0x9e3779b9) | 1) >>> 0;  // odd, and kept unsigned
    const out: number[] = [];
    for (let i = 0; i < this.hashes; i++) out.push((h1 + i * h2) % this.size);
    return out;
  }

  add(item: string): void {
    for (const p of this.positions(item)) this.bits[p >> 3] |= 1 << (p & 7);
  }

  // false: definitely never added. true: probably added.
  mightContain(item: string): boolean {
    return this.positions(item).every((p) => (this.bits[p >> 3] & (1 << (p & 7))) !== 0);
  }
}
