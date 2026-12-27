import { hash32 } from "./bloom.ts";

export class CountMinSketch {
  private readonly rows: Uint32Array[];
  private readonly width: number;

  constructor(width: number, depth: number) {
    this.width = width;
    this.rows = Array.from({ length: depth }, () => new Uint32Array(width));
  }

  add(item: string, count = 1): void {
    this.rows.forEach((row, i) => { row[hash32(item, i * 0x9e3779b9) % this.width] += count; });
  }

  // Never less than the true count. Collisions can only push it up.
  estimate(item: string): number {
    return Math.min(...this.rows.map((row, i) => row[hash32(item, i * 0x9e3779b9) % this.width]));
  }
}
