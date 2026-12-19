import { describe, expect, it } from 'vitest';
import { dbToGain, gainToDb, LoudnessMeter, PeakLimiter, type PlanarChunk } from '../loudness';

const SR = 48_000;

/** Sinus stereo planar (kedua kanal sama). */
function sine(freq: number, amp: number, sec: number, t0 = 0): Float32Array {
  const n = Math.round(sec * SR);
  const d = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const v = amp * Math.sin((2 * Math.PI * freq * (i + t0 * SR)) / SR); d[i] = v; d[n + i] = v; }
  return d;
}

function measure(data: Float32Array, chunkSec = 1): number {
  const m = new LoudnessMeter(SR);
  const n = data.length / 2;
  const step = Math.round(chunkSec * SR);
  for (let s = 0; s < n; s += step) {
    const f = Math.min(step, n - s);
    const c = new Float32Array(f * 2);
    c.set(data.subarray(s, s + f), 0);
    c.set(data.subarray(n + s, n + s + f), f);
    m.push(c, f);
  }
  return m.integrated();
}

describe('LoudnessMeter (BS.1770)', () => {
  it('sinus 997 Hz −20 dBFS stereo ≈ −20 LUFS (acuan EBU Tech 3341)', () => {
    expect(Math.abs(measure(sine(997, dbToGain(-20), 5)) + 20)).toBeLessThan(0.1);
  });

  it('hasil tidak bergantung pada ukuran potongan', () => {
    const d = sine(440, 0.3, 6);
    expect(measure(d, 0.37)).toBeCloseTo(measure(d, 2), 6);
  });

  it('gerbang: hening panjang tidak menurunkan loudness; hening total = −Infinity', () => {
    const tone = sine(997, dbToGain(-23), 4);
    const n = tone.length / 2, pad = SR * 8;
    const withSilence = new Float32Array((n + pad) * 2);
    withSilence.set(tone.subarray(0, n), 0);
    withSilence.set(tone.subarray(n), n + pad);
    // Blok 400 ms di tepi nada (setengah hening) ikut lolos gerbang relatif → sedikit di bawah −23.
    expect(Math.abs(measure(withSilence) + 23)).toBeLessThan(0.3);
    expect(measure(new Float32Array(SR * 4))).toBe(-Infinity);
  });
});

describe('PeakLimiter', () => {
  function run(data: Float32Array, ceilingDb: number, chunkSec: number): Float32Array {
    const lim = new PeakLimiter(SR, ceilingDb);
    const n = data.length / 2, step = Math.round(chunkSec * SR);
    const out = new Float32Array(data.length);
    const put = (c: PlanarChunk | null) => {
      if (!c) return;
      const s = Math.round(c.timestamp * SR);
      out.set(c.data.subarray(0, c.frames), s);
      out.set(c.data.subarray(c.frames), n + s);
    };
    for (let s = 0; s < n; s += step) {
      const f = Math.min(step, n - s);
      const c = new Float32Array(f * 2);
      c.set(data.subarray(s, s + f), 0);
      c.set(data.subarray(n + s, n + s + f), f);
      put(lim.push({ timestamp: s / SR, data: c, frames: f }));
    }
    put(lim.flush());
    return out;
  }
  const peak = (d: Float32Array) => d.reduce((p, v) => Math.max(p, Math.abs(v)), 0);

  it('menahan puncak di bawah batas, tanpa geser waktu, hasil sama untuk potongan berbeda', () => {
    // Nada + hentakan keras (seperti sfx_gebrak di atas dialog).
    const d = sine(220, 0.5, 3);
    const n = d.length / 2;
    for (let i = SR; i < SR + 2400; i++) { const k = 1.8 * Math.exp(-(i - SR) / 400) * Math.sin(i * 0.3); d[i]! += k; d[n + i]! += k; }
    const a = run(d, -1, 0.5), b = run(d, -1, 1.3);
    expect(peak(a)).toBeLessThanOrEqual(dbToGain(-1) + 1e-6);
    expect(Array.from(a)).toEqual(Array.from(b));
    // Jauh dari hentakan: sinyal tidak diubah (tanpa delay, tanpa reduksi).
    for (const i of [1000, 2 * SR + 5000]) expect(a[i]).toBeCloseTo(d[i]!, 6);
  });

  it('sinyal di bawah batas lolos utuh', () => {
    const d = sine(1000, 0.4, 1);
    const lim = new PeakLimiter(SR, -1);
    expect(lim.push({ timestamp: 0, data: d, frames: d.length / 2 })).toBeNull();
    const out = lim.flush()!;
    expect(Array.from(out.data)).toEqual(Array.from(d));
    expect(lim.maxReductionDb).toBe(0);
  });

  it('dbToGain / gainToDb', () => {
    expect(gainToDb(dbToGain(-14))).toBeCloseTo(-14, 9);
  });
});
