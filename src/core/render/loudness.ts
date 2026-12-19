// Loudness mix akhir (Studio Animasi F1, berlaku untuk spec mana pun yang menyalakan `output.loudness`):
// 1) LoudnessMeter — loudness terintegrasi ITU-R BS.1770-4 / EBU R128 (K-weighting, blok 400 ms overlap 75%,
//    gerbang absolut −70 LUFS + relatif −10 LU). Streaming per potongan, memori ~O(durasi/100 ms).
// 2) PeakLimiter — limiter lookahead 2 ms dengan deteksi puncak antar-sampel (interpolasi kubik di titik tengah),
//    menjaga keluaran ≤ batas true-peak (mis. −1 dBTP). Tanpa delay keluaran: potongan ditahan sampai potongan
//    berikutnya tiba agar lookahead bisa "mengintip" ke depan, lalu dikeluarkan pada timestamp aslinya.
// Fungsi murni tanpa Web Audio → teruji di vitest dan identik di pratinjau maupun render.

/** Koefisien K-weighting BS.1770 untuk 48 kHz (tahap 1: high-shelf "kepala", tahap 2: high-pass RLB). */
const K48 = {
  shelf: { b: [1.53512485958697, -2.69169618940638, 1.19839281085285], a: [-1.69065929318241, 0.73248077421585] },
  hp: { b: [1.0, -2.0, 1.0], a: [-1.99004745483398, 0.99007225036621] },
} as const;

class Biquad {
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;
  constructor(private readonly b: readonly number[], private readonly a: readonly number[]) {}
  step(x: number): number {
    const y = this.b[0]! * x + this.b[1]! * this.x1 + this.b[2]! * this.x2 - this.a[0]! * this.y1 - this.a[1]! * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export const dbToGain = (db: number) => 10 ** (db / 20);
export const gainToDb = (g: number) => 20 * Math.log10(g);

export class LoudnessMeter {
  private readonly filters: [Biquad, Biquad][];
  private readonly sub: number;
  /** Jumlah kuadrat (semua kanal, bobot 1) per sub-blok 100 ms yang sudah lengkap. */
  private readonly subs: number[] = [];
  private acc = 0;
  private n = 0;
  private peak = 0;

  constructor(sampleRate: number, channels = 2) {
    if (sampleRate !== 48_000) throw new Error('LoudnessMeter: hanya 48 kHz (AUDIO_SAMPLE_RATE)');
    this.sub = sampleRate / 10;
    this.filters = Array.from({ length: channels }, () => [new Biquad(K48.shelf.b, K48.shelf.a), new Biquad(K48.hp.b, K48.hp.a)]);
  }

  /** Data planar (kanal 0 lalu kanal 1), `frames` sampel per kanal. */
  push(data: Float32Array, frames: number): void {
    const ch = this.filters.length;
    for (let i = 0; i < frames; i++) {
      let e = 0;
      for (let c = 0; c < ch; c++) {
        const x = data[c * frames + i]!;
        const ax = Math.abs(x);
        if (ax > this.peak) this.peak = ax;
        const [f1, f2] = this.filters[c]!;
        const y = f2.step(f1.step(x));
        e += y * y;
      }
      this.acc += e;
      if (++this.n === this.sub) { this.subs.push(this.acc); this.acc = 0; this.n = 0; }
    }
  }

  /** Puncak sampel (linear) yang pernah lewat. */
  get samplePeak(): number { return this.peak; }

  /** Loudness terintegrasi (LUFS); −Infinity bila hening / lebih pendek dari satu blok 400 ms. */
  integrated(): number {
    const z: number[] = [];
    for (let j = 0; j + 4 <= this.subs.length; j++) z.push((this.subs[j]! + this.subs[j + 1]! + this.subs[j + 2]! + this.subs[j + 3]!) / (4 * this.sub));
    const lufs = (e: number) => -0.691 + 10 * Math.log10(e);
    const abs = z.filter((e) => e > 0 && lufs(e) > -70);
    if (!abs.length) return -Infinity;
    const rel = lufs(abs.reduce((p, q) => p + q, 0) / abs.length) - 10;
    const gated = abs.filter((e) => lufs(e) > rel);
    return lufs(gated.reduce((p, q) => p + q, 0) / gated.length);
  }
}

export interface PlanarChunk { timestamp: number; data: Float32Array; frames: number }

/** Interpolasi kubik (Catmull-Rom) di titik tengah antara b dan c. */
const mid = (a: number, b: number, c: number, d: number) => (-a + 9 * b + 9 * c - d) / 16;

export class PeakLimiter {
  /** Lookahead (sampel) = panjang rata-rata gerak gain. */
  readonly L: number;
  private readonly ceiling: number;
  private readonly release: number;
  private pending: PlanarChunk | null = null;
  private g = 1;
  /** m[j] terakhir (L−1 nilai) untuk rata-rata gerak lintas potongan. */
  private mTail: number[] = [];
  /** Sampel terakhir per kanal dari potongan sebelumnya (untuk interpolasi puncak). */
  private prevSample: number[] = [];
  /** Reduksi gain terbesar yang pernah dipakai (dB, ≤ 0). */
  maxReductionDb = 0;

  constructor(sampleRate: number, ceilingDb: number, private readonly channels = 2, lookaheadMs = 2, releaseMs = 80) {
    this.L = Math.max(1, Math.round((sampleRate * lookaheadMs) / 1000));
    this.ceiling = dbToGain(ceilingDb);
    this.release = 1 - Math.exp(-1 / ((sampleRate * releaseMs) / 1000));
    this.prevSample = new Array<number>(channels).fill(0);
  }

  /** Masukkan potongan berikutnya; kembalikan potongan SEBELUMNYA yang sudah dibatasi (atau null di awal). */
  push(chunk: PlanarChunk): PlanarChunk | null {
    const out = this.pending ? this.process(this.pending, chunk) : null;
    this.pending = chunk;
    return out;
  }

  /** Keluarkan potongan terakhir (tanpa sinyal lanjutan). */
  flush(): PlanarChunk | null {
    const out = this.pending ? this.process(this.pending, null) : null;
    this.pending = null;
    return out;
  }

  private process(cur: PlanarChunk, next: PlanarChunk | null): PlanarChunk {
    const { frames: F, data } = cur;
    const L = this.L, C = this.channels;
    const N = F + L + 2;
    // Sinyal kerja per kanal: [sampel sebelumnya, potongan ini, lookahead dari potongan berikutnya (atau 0)].
    const sig = (c: number, i: number): number => {
      if (i < 0) return this.prevSample[c]!;
      if (i < F) return data[c * F + i]!;
      const k = i - F;
      return next && k < next.frames ? next.data[c * next.frames + k]! : 0;
    };
    // need[i] = gain maksimum agar puncak di sekitar sampel i (termasuk titik tengah ke i+1) ≤ batas.
    const need = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let p = 0;
      for (let c = 0; c < C; c++) {
        const b = sig(c, i), cc = sig(c, i + 1);
        p = Math.max(p, Math.abs(b), Math.abs(mid(sig(c, i - 1), b, cc, sig(c, i + 2))));
      }
      need[i] = p > this.ceiling ? this.ceiling / p : 1;
    }
    // m[j] = min need[j..j+L] (deque minimum geser), lalu gain = rata-rata m pada L sampel terakhir → pasti ≤ need[j].
    const m = new Float64Array(F);
    const dq = new Int32Array(N);
    let h = 0, t = 0;
    for (let i = 0; i <= L && i < N; i++) { while (t > h && need[dq[t - 1]!]! >= need[i]!) t--; dq[t++] = i; }
    for (let j = 0; j < F; j++) {
      while (dq[h]! < j) h++;
      m[j] = need[dq[h]!]!;
      const add = j + L + 1;
      if (add < N) { while (t > h && need[dq[t - 1]!]! >= need[add]!) t--; dq[t++] = add; }
    }
    // Jendela rata-rata gerak (cincin L nilai), diisi lanjutan dari potongan sebelumnya.
    const ring = new Float64Array(L).fill(1);
    let sum = L;
    let r = 0;
    for (const v of this.mTail) { sum += v - ring[r]!; ring[r] = v; r = (r + 1) % L; }
    const outData = new Float32Array(data.length);
    let worst = 1;
    for (let j = 0; j < F; j++) {
      sum += m[j]! - ring[r]!; ring[r] = m[j]!; r = (r + 1) % L;
      const avg = sum / L;
      // Turun seketika ke rata-rata (sudah aman), naik pelan (release) — tidak pernah di atas avg.
      this.g = avg < this.g ? avg : this.g + (avg - this.g) * this.release;
      if (this.g < worst) worst = this.g;
      for (let c = 0; c < C; c++) {
        const y = data[c * F + j]! * this.g;
        outData[c * F + j] = y > this.ceiling ? this.ceiling : y < -this.ceiling ? -this.ceiling : y; // pengaman akhir
      }
    }
    // L−1 nilai m terakhir, urut dari terlama.
    const keep: number[] = [];
    for (let k = 1; k < L; k++) keep.push(ring[(r + k) % L]!);
    this.mTail = keep;
    for (let c = 0; c < C; c++) this.prevSample[c] = F ? data[c * F + F - 1]! : this.prevSample[c]!;
    this.maxReductionDb = Math.min(this.maxReductionDb, gainToDb(worst));
    return { timestamp: cur.timestamp, data: outData, frames: F };
  }
}
