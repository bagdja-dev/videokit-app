// Pembersihan rekaman beat di browser sebelum diunggah (overview §7.4): potong hening awal/akhir + batas puncak.
// Normalisasi loudness tetap sekali di mix akhir (−14 LUFS), bukan di sini.

/** Puncak maksimum setelah dibatasi (−1 dBFS). */
export const PEAK_CEILING = 0.891;

function blockRms(x: Float32Array, sampleRate: number): { rms: Float32Array; block: number } {
  const block = Math.max(1, Math.round(sampleRate * 0.01));
  const n = Math.floor(x.length / block);
  const rms = new Float32Array(n);
  for (let b = 0; b < n; b++) {
    let e = 0;
    for (let i = b * block; i < (b + 1) * block; i++) e += x[i]! * x[i]!;
    rms[b] = Math.sqrt(e / block);
  }
  return { rms, block };
}

/**
 * Potong hening di awal & akhir (blok 10 ms di bawah 6% puncak RMS), sisakan `padMs` agar napas/konsonan awal
 * tidak terpotong. Rekaman hening total dikembalikan apa adanya.
 */
export function trimSilence(x: Float32Array, sampleRate: number, padMs = 120): { samples: Float32Array; startMs: number } {
  const { rms, block } = blockRms(x, sampleRate);
  let peak = 0;
  for (const v of rms) peak = Math.max(peak, v);
  if (peak < 1e-4) return { samples: x, startMs: 0 };
  const th = peak * 0.06;
  let a = 0, b = rms.length - 1;
  while (a < rms.length && rms[a]! < th) a++;
  while (b > a && rms[b]! < th) b--;
  const pad = Math.round((padMs / 1000) * sampleRate);
  const start = Math.max(0, a * block - pad);
  const end = Math.min(x.length, (b + 1) * block + pad);
  return { samples: x.slice(start, end), startMs: Math.round((start / sampleRate) * 1000) };
}

/** Turunkan seluruh rekaman bila puncaknya melewati batas (tanpa mengubah dinamika). */
export function peakLimit(x: Float32Array, ceiling = PEAK_CEILING): Float32Array {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak <= ceiling) return x;
  const g = ceiling / peak;
  return x.map((v) => v * g);
}
