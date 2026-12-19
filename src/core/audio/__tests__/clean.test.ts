import { describe, expect, it } from 'vitest';
import { peakLimit, trimSilence } from '../clean';

const SR = 16_000;
const tone = (ms: number, amp = 0.5) => Float32Array.from({ length: (SR * ms) / 1000 }, (_, i) => amp * Math.sin((2 * Math.PI * 220 * i) / SR));
const silence = (ms: number) => new Float32Array((SR * ms) / 1000);
const concat = (...xs: Float32Array[]) => { const out = new Float32Array(xs.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of xs) { out.set(x, o); o += x.length; } return out; };

describe('trimSilence', () => {
  it('membuang hening awal & akhir dengan sisa padding', () => {
    const r = trimSilence(concat(silence(1000), tone(500), silence(800)), SR, 100);
    expect(r.startMs).toBe(900);
    expect(Math.round((r.samples.length / SR) * 1000)).toBe(700);
  });
  it('hening total tidak diubah', () => {
    const x = silence(300);
    expect(trimSilence(x, SR).samples).toBe(x);
  });
});

describe('peakLimit', () => {
  it('rekaman terlalu keras diturunkan ke batas, yang aman dibiarkan', () => {
    const loud = tone(100, 1.2);
    expect(Math.max(...peakLimit(loud).map(Math.abs))).toBeCloseTo(0.891, 3);
    const ok = tone(100, 0.5);
    expect(peakLimit(ok)).toBe(ok);
  });
});
