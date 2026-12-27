export class Histogram {
  readonly bounds: number[];
  readonly counts: number[];            // counts[i] = observations <= bounds[i]; last slot is "above all bounds"
  sum = 0;
  constructor(bounds: number[]) { this.bounds = bounds; this.counts = new Array(bounds.length + 1).fill(0); }

  observe(value: number): void {
    let i = this.bounds.findIndex((b) => value <= b);
    if (i < 0) i = this.bounds.length;
    this.counts[i]++; this.sum += value;
  }

  get total(): number { return this.counts.reduce((a, b) => a + b, 0); }

  /** Estimates a quantile by assuming values are spread evenly inside the bucket it falls in. */
  quantile(q: number): number {
    const rank = q * this.total;
    let seen = 0;
    for (let i = 0; i < this.counts.length; i++) {
      if (seen + this.counts[i] >= rank && this.counts[i] > 0) {
        if (i === this.bounds.length) return this.bounds[i - 1];      // above the last bound: unknown, report the bound
        const lower = i === 0 ? 0 : this.bounds[i - 1];
        return lower + ((rank - seen) / this.counts[i]) * (this.bounds[i] - lower);
      }
      seen += this.counts[i];
    }
    return NaN;
  }

  /** Histograms with the same bounds add: this is what makes them work across servers. */
  merge(other: Histogram): Histogram {
    const h = new Histogram(this.bounds);
    for (let i = 0; i < h.counts.length; i++) h.counts[i] = this.counts[i] + other.counts[i];
    h.sum = this.sum + other.sum;
    return h;
  }
}
