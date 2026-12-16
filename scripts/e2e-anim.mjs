// E2E PoC Studio Animasi (Fase F0): build → server statis COOP/COEP → Chrome headless membuka /dev/anim-lab/?auto=1 →
// uji determinisme (2 worker berurutan + 1 worker urutan acak), render episode contoh 1080×1920 → MP4 diperiksa
// ffprobe & beberapa frame diekstrak ke e2e-output/anim_<gaya>_<t>s.png untuk ditinjau.
// Pakai: npm run e2e:anim   (SKIP_BUILD=1 memakai out/ yang ada; ANIM_EP=f0 episode F0 (default F1); ANIM_STYLE=flat; ANIM_RAW=1 solver mati)
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { mockApiBuildEnv, startMockAuthApi } from './lib/mock-auth-api.mjs';

const FF = existsSync('/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg') ? '/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg' : 'ffmpeg';
const FP = existsSync('/opt/homebrew/opt/ffmpeg-full/bin/ffprobe') ? '/opt/homebrew/opt/ffmpeg-full/bin/ffprobe' : 'ffprobe';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 8793;
const STYLE = process.env.ANIM_STYLE === 'flat' ? 'flat' : 'toy';
const EP = process.env.ANIM_EP === 'f0' ? 'f0' : 'f1';
const TAG = `${EP}_${STYLE}${process.env.ANIM_RAW ? '_raw' : ''}`;
const OUT = 'e2e-output';
mkdirSync(OUT, { recursive: true });
execFileSync('node', ['scripts/make-anim-samples.mjs'], { stdio: 'inherit' });
if (!process.env.SKIP_BUILD) execFileSync('npm', ['run', 'build'], { stdio: 'inherit', env: mockApiBuildEnv() });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.png': 'image/png', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.vrm': 'model/gltf-binary', '.task': 'application/octet-stream' };
const body = (req) => new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); });
let resolveReport;
const reportP = new Promise((r) => { resolveReport = r; });
const server = createServer(async (req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/__e2e/upload') { writeFileSync(`${OUT}/anim_${TAG}.mp4`, await body(req)); return res.end('ok'); }
  if (req.method === 'POST' && url.pathname === '/__e2e/report') { const r = JSON.parse((await body(req)).toString()); res.end('ok'); return resolveReport(r); }
  let p = normalize(join('out', decodeURIComponent(url.pathname)));
  if (!p.startsWith('out')) { res.statusCode = 403; return res.end(); }
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('Content-Type', TYPES[extname(p)] ?? 'application/octet-stream');
  res.setHeader('Content-Length', statSync(p).size);
  createReadStream(p).pipe(res);
});
await new Promise((ok) => server.listen(PORT, ok));
const mockApi = await startMockAuthApi({ mode: 'always', appOrigin: `http://localhost:${PORT}` });
const profile = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'vk-anim-'));
const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--enable-unsafe-swiftshader',
  `http://localhost:${PORT}/dev/anim-lab/?auto=1&ep=${EP}&style=${STYLE}${process.env.ANIM_RAW ? '&raw=1' : ''}`], { stdio: 'ignore' });
const timer = setTimeout(() => { console.error('TIMEOUT'); chrome.kill('SIGKILL'); process.exit(2); }, +(process.env.TIMEOUT_MS ?? 300_000));
const report = await reportP;
clearTimeout(timer);
chrome.kill('SIGKILL'); server.close(); mockApi.server.close();

let probe = null;
const MP4 = `${OUT}/anim_${TAG}.mp4`;
if (existsSync(MP4)) {
  probe = JSON.parse(execFileSync(FP, ['-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'json', MP4]).toString());
  const times = (process.env.FRAMES ?? (EP === 'f0' ? '0.5,1.5,3.0,4.2,6.0,8.2,10.5' : '0.4,2.0,4.5,7.0,9.5,12.0,14.5,17.0,19.5,22.0,24.5,27.0')).split(',');
  for (const t of times) execFileSync(FF, ['-v', 'error', '-y', '-ss', t, '-i', MP4, '-frames:v', '1', '-vf', 'scale=540:-1', `${OUT}/anim_${TAG}_${t}s.png`]);
}
const v = probe?.streams.find((s) => s.width), a = probe?.streams.find((s) => !s.width);
// Loudness keluaran diukur ffmpeg (EBU R128) — pembanding independen untuk meter di browser.
let ebu = null;
if (existsSync(MP4)) {
  const log = execFileSync(FF, ['-hide_banner', '-nostats', '-i', MP4, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] }).toString();
  const summary = log.slice(log.lastIndexOf('Summary:'));
  ebu = { I: +(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1] ?? NaN), truePeak: +(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1] ?? NaN) };
}
const pass = !!report.ok && v?.codec_name === 'h264' && v?.width === 1080 && v?.height === 1920 && a?.codec_name === 'aac'
  && Math.abs(+probe.format.duration - report.durationMs / 1000) < 0.2
  && !!ebu && Math.abs(ebu.I + 14) <= 1 && ebu.truePeak <= -0.5;
const out = { pass, ...report, mp4: probe && { video: v, audio: a, duration: +probe.format.duration, ebur128: ebu } };
writeFileSync(`${OUT}/e2e-anim-${TAG}.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
process.exit(pass ? 0 : 1);
