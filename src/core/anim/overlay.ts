// Teks overlay per scene (headline / subtext / tag) gaya konten Shorts, digambar 2D di atas adegan 3D.
// Kode SAMA untuk pratinjau (main thread) dan render (compositor worker). Deterministik: hanya fungsi dari t.
import type { CompiledEpisode } from './timeline';
import { sceneAt } from './timeline';

export const OVERLAY_FONT = 'AnimPoppins';
const FONT_URL = '/fonts/latin-v1/Poppins-Bold.ttf';

let fontReady: Promise<void> | null = null;
/** Muat Poppins Bold sekali per konteks (window atau worker). Gagal → jatuh ke sans-serif. */
export function loadOverlayFont(): Promise<void> {
  const scope = globalThis as unknown as { fonts?: FontFaceSet; FontFace?: typeof FontFace };
  if (!scope.fonts || !scope.FontFace) return Promise.resolve();
  fontReady ??= new scope.FontFace(OVERLAY_FONT, `url(${FONT_URL})`, { weight: '700' }).load()
    .then((f) => { scope.fonts!.add(f); })
    .catch(() => undefined);
  return fontReady;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function wrapLines(ctx: Ctx, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > maxW && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

const easeOutBack = (u: number) => { const c = 1.70158; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };

/** Gambar overlay scene aktif pada tMs (waktu episode). W×H = ukuran kanvas tujuan. */
export function drawOverlay(ctx: Ctx, ep: CompiledEpisode, tMs: number, W: number, H: number): void {
  const sc = sceneAt(ep, tMs);
  const o = sc.overlay;
  if (!o || (!o.headline && !o.subtext && !o.tag)) return;
  const local = tMs - sc.startMs;
  const out = sc.endMs - tMs;
  const appear = Math.min(1, local / 350);
  const fade = Math.min(1, out / 200);
  if (appear <= 0 || fade <= 0) return;
  const u = W / 1080;
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  // Zona aman atas 9:16 (hindari UI platform di 10% atas).
  let y = H * 0.11;
  if (o.tag) {
    ctx.font = `700 ${Math.round(34 * u)}px ${OVERLAY_FONT}, sans-serif`;
    const tw = ctx.measureText(o.tag.toUpperCase()).width + 40 * u;
    const s = Math.min(1, appear * 1.4);
    ctx.globalAlpha = fade * s;
    ctx.fillStyle = '#d22630';
    roundRect(ctx, (W - tw) / 2, y, tw, 56 * u, 28 * u);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(o.tag.toUpperCase(), W / 2, y + 10 * u);
    y += 76 * u;
  }
  if (o.headline) {
    const size = Math.round(68 * u);
    ctx.font = `700 ${size}px ${OVERLAY_FONT}, sans-serif`;
    const lines = wrapLines(ctx, o.headline, W * 0.84);
    const scale = easeOutBack(Math.min(1, appear));
    ctx.globalAlpha = fade * Math.min(1, appear * 2);
    ctx.lineJoin = 'round';
    for (const line of lines) {
      ctx.save();
      ctx.translate(W / 2, y + size / 2);
      ctx.scale(scale, scale);
      ctx.lineWidth = 14 * u;
      ctx.strokeStyle = '#1a1416';
      ctx.strokeText(line, 0, -size / 2);
      ctx.fillStyle = '#ffd43b';
      ctx.fillText(line, 0, -size / 2);
      ctx.restore();
      y += size * 1.12;
    }
    y += 10 * u;
  }
  if (o.subtext) {
    const size = Math.round(40 * u);
    ctx.font = `700 ${size}px ${OVERLAY_FONT}, sans-serif`;
    const a2 = Math.min(1, Math.max(0, (local - 250) / 300));
    ctx.globalAlpha = fade * a2;
    for (const line of wrapLines(ctx, o.subtext, W * 0.8)) {
      const tw = ctx.measureText(line).width + 32 * u;
      ctx.fillStyle = 'rgba(26,20,22,0.72)';
      roundRect(ctx, (W - tw) / 2, y - 6 * u, tw, size + 16 * u, 12 * u);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line, W / 2, y + 2 * u);
      y += size + 22 * u;
    }
  }
  ctx.restore();
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
