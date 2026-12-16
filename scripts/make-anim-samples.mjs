// Audio dialog contoh untuk Anim Lab (F0/F1 Studio Animasi): suara TTS bawaan macOS (Damayanti, id_ID) → m4a.
// Hanya untuk uji lip-sync & durasi; suara channel diputuskan di AS-D5. Pakai: node scripts/make-anim-samples.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

mkdirSync('e2e-output', { recursive: true });
await build({
  stdin: { contents: "export { SAMPLE_LINES } from './src/core/anim/samples/f0-office'; export { F1_LINES } from './src/core/anim/samples/f1-satire';", resolveDir: '.', loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: 'e2e-output/.anim-lines.mjs', logLevel: 'warning',
});
const { SAMPLE_LINES, F1_LINES } = await import(new URL('../e2e-output/.anim-lines.mjs', import.meta.url).href);

const FF = process.env.FFMPEG ?? (existsSync('/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg') ? '/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg' : 'ffmpeg');
const OUT = 'public/dev-samples/anim';
mkdirSync(OUT, { recursive: true });
const VOICE = process.env.ANIM_VOICE ?? 'Damayanti';

for (const l of [...SAMPLE_LINES, ...F1_LINES]) {
  const out = `${OUT}/${l.id}.m4a`;
  if (existsSync(out) && !process.env.FORCE) continue;
  const aiff = `${OUT}/${l.id}.aiff`;
  execFileSync('say', ['-v', VOICE, '-r', '185', '-o', aiff, l.text]);
  // potong hening awal/akhir, mono 48 kHz, AAC
  execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-i', aiff,
    '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse',
    '-ar', '48000', '-ac', '1', '-c:a', 'aac', '-b:a', '128k', out]);
  rmSync(aiff);
  console.log(`✓ ${out}  "${l.text}"`);
}
