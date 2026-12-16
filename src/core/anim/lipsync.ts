// Lip-sync v0/v1 (overview §6, AS-D8): viseme per frame dari energi audio dan/atau vokal teks dialog.
// Hasil berupa string satu karakter per frame (VISEMES) yang disimpan di beat — render tidak perlu menganalisis audio.
import type { Viseme } from './types';

const VOWEL: Record<string, Viseme> = { a: 'A', i: 'I', u: 'U', e: 'E', o: 'O' };

/** Urutan vokal kalimat (ejaan Indonesia fonetis): "Lho, ini surat" → O I I U A. */
export function vowelsOf(line: string): Viseme[] {
  const out: Viseme[] = [];
  for (const ch of line.toLowerCase()) { const v = VOWEL[ch]; if (v) out.push(v); }
  return out;
}

/** Perkiraan durasi ucapan bila belum ada audio (±13 karakter/detik + jeda tanda baca). */
export function estimateSpeechMs(line: string): number {
  const pauses = (line.match(/[,.!?;:]/g) ?? []).length;
  return Math.max(900, Math.round(line.length * 72 + pauses * 120 + 250));
}

/**
 * Tanpa audio: vokal teks disebar merata sepanjang durasi, diselingi mulut tertutup di tanda baca & akhir.
 */
export function visemesFromText(line: string, durationMs: number, fps: number): string {
  const frames = Math.max(1, Math.round((durationMs * fps) / 1000));
  const units: Viseme[] = [];
  for (const word of line.toLowerCase().split(/(?=[,.!?;:])|\s+/)) {
    if (/^[,.!?;:]/.test(word)) { units.push('-', '-'); continue; }
    const v = vowelsOf(word);
    units.push(...v, '-');
  }
  if (!units.length) return '-'.repeat(frames);
  let s = '';
  for (let f = 0; f < frames; f++) {
    const u = Math.min(units.length - 1, Math.floor((f / frames) * units.length));
    s += f >= frames - 2 ? '-' : units[u]!;
  }
  return s;
}

/**
 * Dengan audio: energi RMS per frame menentukan buka/tutup; bentuk mulut saat terbuka mengikuti urutan vokal teks
 * yang dipetakan ke "suku kata" (kelompok frame terbuka berurutan). Tanpa teks: A (keras) / O (sedang).
 */
export function visemesFromAudio(samples: Float32Array, sampleRate: number, fps: number, line = ''): string {
  const hop = sampleRate / fps;
  const frames = Math.max(1, Math.floor(samples.length / hop));
  const rms = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const a = Math.floor(f * hop), b = Math.min(samples.length, Math.floor((f + 1) * hop));
    let sum = 0;
    for (let i = a; i < b; i++) sum += samples[i]! * samples[i]!;
    rms[f] = Math.sqrt(sum / Math.max(1, b - a));
  }
  const sorted = Array.from(rms).sort((x, y) => x - y);
  const ref = sorted[Math.floor(sorted.length * 0.95)] || 1e-6;
  const level = Array.from(rms, (v) => Math.min(1, v / ref));
  const open = level.map((l) => l > 0.14);
  // Tutup celah 1 frame & buang buka 1 frame agar mulut tidak berkedip.
  for (let f = 1; f < frames - 1; f++) {
    if (!open[f] && open[f - 1] && open[f + 1]) open[f] = true;
  }
  for (let f = 1; f < frames - 1; f++) {
    if (open[f] && !open[f - 1] && !open[f + 1]) open[f] = false;
  }
  // Kelompokkan frame terbuka; tiap puncak energi lokal = satu suku kata baru.
  const sylOf = new Int32Array(frames).fill(-1);
  let syl = -1;
  for (let f = 0; f < frames; f++) {
    if (!open[f]) continue;
    const startsGroup = f === 0 || !open[f - 1];
    const peak = f > 1 && level[f - 1]! > level[f - 2]! && level[f - 1]! > level[f]! + 0.08;
    if (startsGroup || peak) syl++;
    sylOf[f] = syl;
  }
  const total = syl + 1;
  const vowels = vowelsOf(line);
  let s = '';
  for (let f = 0; f < frames; f++) {
    if (sylOf[f]! < 0) { s += '-'; continue; }
    // Skala indeks suku kata audio ke jumlah vokal teks (jumlah puncak audio jarang persis sama).
    if (vowels.length) s += vowels[Math.min(vowels.length - 1, Math.floor((sylOf[f]! * vowels.length) / total))]!;
    else s += level[f]! > 0.55 ? 'A' : 'O';
  }
  return s;
}
