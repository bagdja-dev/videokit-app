#!/usr/bin/env node
// Sintesis pustaka audio Studio Animasi (efek suara + musik latar) dari nol — tanpa sampel pihak ketiga, jadi bebas
// lisensi (lihat docs/anim-audio-assets.md). Deterministik (PRNG berbenih): jalankan ulang = berkas sama.
//   node scripts/make-anim-audio.mjs        → public/anim-audio/<id>.m4a
// Butuh ffmpeg di PATH (hanya untuk encode AAC).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SR = 44100;
const OUT = new URL('../public/anim-audio/', import.meta.url).pathname;
const TMP = join(tmpdir(), `anim-audio-${process.pid}`);
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });

// ---------- primitif
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const buf = (sec) => new Float32Array(Math.ceil(sec * SR));
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
/** Tambah suara ke buffer pada detik `at`; `wrap` = loop (ekor melingkar ke awal). */
function addVoice(out, at, dur, fn, gain = 1, wrap = false) {
  const s0 = Math.round(at * SR), n = Math.round(dur * SR);
  for (let i = 0; i < n; i++) {
    let k = s0 + i;
    if (wrap) k %= out.length; else if (k >= out.length) break;
    out[k] += fn(i / SR, i) * gain;
  }
}
const expEnv = (t, decay) => Math.exp(-t / decay);
const adsr = (t, dur, a, r) => (t < a ? t / a : 1) * (t > dur - r ? Math.max(0, (dur - t) / r) : 1);
function lowpass(x, cutoff) {
  const y = new Float32Array(x.length);
  const k = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);
  let s = 0;
  for (let i = 0; i < x.length; i++) { s += (x[i] - s) * k; y[i] = s; }
  return y;
}
const highpass = (x, cutoff) => { const lp = lowpass(x, cutoff); return x.map((v, i) => v - lp[i]); };
function noise(sec, seed) { const r = rng(seed); const b = buf(sec); for (let i = 0; i < b.length; i++) b[i] = r() * 2 - 1; return b; }
function mixInto(out, src, at = 0, gain = 1) { const s0 = Math.round(at * SR); for (let i = 0; i < src.length && s0 + i < out.length; i++) out[s0 + i] += src[i] * gain; }
function normalize(x, peak = 0.89) { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m; return x; }
function fadeEdges(x, ms = 5) { const n = Math.round((ms / 1000) * SR); for (let i = 0; i < n && i < x.length; i++) { x[i] *= i / n; x[x.length - 1 - i] *= i / n; } return x; }
/** Nada dengan perubahan frekuensi (glide eksponensial). */
const sweepSine = (f0, f1, glide) => { let ph = 0; return (t) => { const f = f1 + (f0 - f1) * Math.exp(-t / glide); ph += (2 * Math.PI * f) / SR; return Math.sin(ph); }; };
const saw = (f) => (t) => 2 * ((t * f) % 1) - 1;
const sq = (f) => (t) => ((t * f) % 1 < 0.5 ? 1 : -1);

function thud(out, at, f0, f1, decay, gain, seed) {
  const tone = sweepSine(f0, f1, decay * 0.5);
  addVoice(out, at, decay * 6, (t) => tone(t) * expEnv(t, decay), gain);
  const n = lowpass(noise(0.08, seed), 1800);
  mixInto(out, n.map((v, i) => v * expEnv(i / SR, 0.015)), at, gain * 0.6);
}

// ---------- efek suara
const SFX = {
  sfx_gebrak() { const o = buf(0.5); thud(o, 0, 110, 48, 0.09, 1, 1); mixInto(o, lowpass(noise(0.2, 2), 900).map((v, i) => v * expEnv(i / SR, 0.05)), 0, 0.7); return o; },
  sfx_kaget() {
    const o = buf(1.2);
    for (const n of [60, 63, 66, 72]) addVoice(o, 0, 1.2, (t) => (saw(midi(n))(t) * 0.6 + Math.sin(2 * Math.PI * midi(n) * t) * 0.4) * Math.min(1, t / 0.008) * expEnv(t, 0.45), 0.25);
    const f = lowpass(o, 2600); thud(f, 0, 90, 55, 0.18, 0.9, 3); return f;
  },
  sfx_ketik() {
    const o = buf(1.6); const r = rng(4); let t = 0.02;
    while (t < 1.5) { const click = highpass(noise(0.03, Math.floor(r() * 1e6)), 1500).map((v, i) => v * expEnv(i / SR, 0.004)); mixInto(o, click, t, 0.5 + r() * 0.5); t += 0.07 + r() * 0.09 + (r() < 0.12 ? 0.18 : 0); }
    return o;
  },
  sfx_telepon() {
    const o = buf(2.0);
    for (const at of [0, 0.6]) addVoice(o, at, 0.42, (t) => (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 480 * t)) * (0.6 + 0.4 * Math.sign(Math.sin(2 * Math.PI * 20 * t))) * adsr(t, 0.42, 0.005, 0.02), 0.5);
    return o;
  },
  sfx_ketuk_pintu() { const o = buf(1.0); [0, 0.22, 0.44].forEach((at, k) => thud(o, at, 260, 170, 0.035, 0.9 - k * 0.05, 10 + k)); return lowpass(o, 3000); },
  sfx_stempel() { const o = buf(0.4); thud(o, 0, 160, 80, 0.05, 1, 20); mixInto(o, highpass(noise(0.08, 21), 2000).map((v, i) => v * expEnv(i / SR, 0.02)), 0.005, 0.4); return o; },
  sfx_kertas() {
    const n = highpass(lowpass(noise(0.6, 30), 6000), 1200); const r = rng(31);
    let env = 0, target = 0;
    return n.map((v, i) => { if (i % 900 === 0) target = r() ** 2; env += (target - env) * 0.004; return v * env * adsr(i / SR, 0.6, 0.03, 0.15); });
  },
  sfx_ding() { const o = buf(1.0); addVoice(o, 0, 1.0, (t) => (Math.sin(2 * Math.PI * 1320 * t) + 0.35 * Math.sin(2 * Math.PI * 2640 * t) * expEnv(t, 0.12) + 0.12 * Math.sin(2 * Math.PI * 3960 * t)) * Math.min(1, t / 0.002) * expEnv(t, 0.32), 0.6); return o; },
  sfx_jangkrik() {
    const o = buf(2.0);
    for (const at of [0.05, 0.75, 1.4]) addVoice(o, at, 0.36, (t) => Math.sin(2 * Math.PI * 4600 * t) * (Math.sin(2 * Math.PI * 32 * t) > 0.2 ? 1 : 0) * adsr(t, 0.36, 0.01, 0.05), 0.35);
    return o;
  },
  sfx_whoosh() {
    const n = noise(0.45, 40); const out = new Float32Array(n.length); let s = 0;
    for (let i = 0; i < n.length; i++) { const u = i / n.length; const cut = 300 + 5000 * Math.sin(Math.PI * u); const k = 1 - Math.exp((-2 * Math.PI * cut) / SR); s += (n[i] - s) * k; out[i] = s * Math.sin(Math.PI * u) ** 1.5; }
    return out;
  },
  sfx_badum() {
    const o = buf(1.1); thud(o, 0, 180, 120, 0.09, 0.8, 50); thud(o, 0.17, 130, 85, 0.11, 0.9, 51);
    mixInto(o, highpass(noise(0.65, 52), 5000).map((v, i) => v * expEnv(i / SR, 0.18)), 0.42, 0.55);
    thud(o, 0.42, 70, 50, 0.08, 0.6, 53);
    return o;
  },
  sfx_langkah() { const o = buf(1.2); [0.02, 0.32, 0.62, 0.92].forEach((at, k) => thud(o, at, 120, 70, 0.03, 0.7 + (k % 2) * 0.15, 60 + k)); return lowpass(o, 2500); },
};

// ---------- musik latar (16 dtk = 8 birama 4/4 @120 bpm, loop mulus)
const BEAT = 0.5, BAR = 2, LEN = 16;
const ep = (f, decay) => (t) => (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t)) * expEnv(t, decay);
const pluck = (f, decay) => (t) => (Math.sin(2 * Math.PI * f * t) * 0.7 + saw(f)(t) * 0.3 * expEnv(t, decay * 0.3)) * Math.min(1, t / 0.004) * expEnv(t, decay);

const BGM = {
  bgm_santai() {
    const o = buf(LEN);
    const chords = [[60, 64, 67, 71], [57, 60, 64, 67], [62, 65, 69, 72], [55, 59, 62, 65]];
    const bass = [36, 33, 38, 31];
    for (let bar = 0; bar < 8; bar++) {
      const c = chords[Math.floor(bar / 2) % 4];
      for (const beat of [0, 1.5, 2.5]) for (const n of c) addVoice(o, bar * BAR + beat * BEAT, 1.6, ep(midi(n), 0.7), 0.07, true);
      const b = bass[Math.floor(bar / 2) % 4];
      [0, 7, 12, 7].forEach((iv, k) => addVoice(o, bar * BAR + k * BEAT, 0.5, pluck(midi(b + iv), 0.22), 0.28, true));
      for (let k = 0; k < 8; k++) { const h = highpass(noise(0.05, bar * 8 + k), 7000).map((v, i) => v * expEnv(i / SR, 0.012)); addVoice(o, bar * BAR + k * BEAT / 2, 0.05, (_t, i) => h[i], k % 2 ? 0.05 : 0.09, true); }
    }
    return lowpass(o, 7000);
  },
  bgm_jenaka() {
    const o = buf(LEN);
    const mel = [72, -1, 76, 74, 72, -1, 67, -1, 69, 71, 72, -1, 74, -1, 72, -1, 76, -1, 77, 76, 74, -1, 71, -1, 72, 74, 72, 71, 72, -1, -1, -1];
    const bass = [48, 55, 48, 55, 53, 60, 55, 50];
    for (let bar = 0; bar < 8; bar++) {
      const b = bass[bar];
      addVoice(o, bar * BAR, 0.4, (t) => sq(midi(b - 12))(t) * expEnv(t, 0.12), 0.16, true);
      addVoice(o, bar * BAR + 2 * BEAT, 0.4, (t) => sq(midi(b - 5))(t) * expEnv(t, 0.12), 0.14, true);
      for (const beat of [1, 3]) for (const n of [b + 12, b + 16, b + 19]) addVoice(o, bar * BAR + beat * BEAT, 0.25, pluck(midi(n), 0.07), 0.07, true);
      for (let k = 0; k < 4; k++) {
        const n = mel[(bar % 4) * 8 + k * 2];
        if (n > 0) addVoice(o, bar * BAR + k * BEAT, 0.4, pluck(midi(n), 0.11), 0.22, true);
        const n2 = mel[(bar % 4) * 8 + k * 2 + 1];
        if (n2 > 0) addVoice(o, bar * BAR + k * BEAT + BEAT / 2, 0.3, pluck(midi(n2), 0.09), 0.18, true);
      }
    }
    return lowpass(o, 5000);
  },
  bgm_tegang() {
    const o = buf(LEN);
    for (let k = 0; k < LEN / (BEAT / 2); k++) {
      const n = k % 16 === 14 ? 39 : 38;
      addVoice(o, k * BEAT / 2, 0.24, (t) => saw(midi(n))(t) * adsr(t, 0.24, 0.005, 0.08), k % 2 ? 0.1 : 0.15, true);
    }
    for (let bar = 0; bar < 8; bar++) {
      for (const n of [50, 51, 57]) addVoice(o, bar * BAR, BAR, (t) => (saw(midi(n) * 1.003)(t) + saw(midi(n) * 0.997)(t)) * adsr(t, BAR, 0.6, 0.6), 0.035, true);
      for (let b = 0; b < 4; b++) { const tone = sweepSine(90, 45, 0.03); addVoice(o, bar * BAR + b * BEAT, 0.3, (t) => tone(t) * expEnv(t, 0.07), 0.45, true); }
    }
    return lowpass(o, 1800);
  },
};

// ---------- tulis
function wav(x) {
  const pcm = Buffer.alloc(x.length * 2);
  for (let i = 0; i < x.length; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
function write(id, x, bitrate, loop) {
  normalize(x, loop ? 0.7 : 0.89);
  if (!loop) fadeEdges(x, 3);
  const w = join(TMP, `${id}.wav`);
  writeFileSync(w, wav(x));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', w, '-c:a', 'aac', '-b:a', bitrate, '-ac', '1', join(OUT, `${id}.m4a`)]);
  console.log(`✓ ${id} (${(x.length / SR).toFixed(2)} dtk)`);
}
for (const [id, fn] of Object.entries(SFX)) write(id, fn(), '64k', false);
for (const [id, fn] of Object.entries(BGM)) write(id, fn(), '96k', true);
rmSync(TMP, { recursive: true, force: true });
