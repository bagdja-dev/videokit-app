// Teks overlay per scene (headline / subtext / tag) gaya konten Shorts, digambar 2D di atas adegan 3D.
// Kode SAMA untuk pratinjau (main thread) dan render (compositor worker). Deterministik: hanya fungsi dari t.
import type { CompiledEpisode } from './timeline';
import { sceneAt } from './timeline';
import { OVERLAY_FONT_SIZE_DEFAULTS, OVERLAY_POSITION_DEFAULTS } from './types';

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
  const horizontal = o.position?.horizontal ?? OVERLAY_POSITION_DEFAULTS.horizontal;
  const vertical = o.position?.vertical ?? OVERLAY_POSITION_DEFAULTS.vertical;
  const x = horizontal === 'left' ? W * 0.08 : horizontal === 'right' ? W * 0.92 : W / 2;
  const tagSize = Math.round((o.fontSize?.tag ?? OVERLAY_FONT_SIZE_DEFAULTS.tag) * u);
  const headlineSize = Math.round((o.fontSize?.headline ?? OVERLAY_FONT_SIZE_DEFAULTS.headline) * u);
  const subtextSize = Math.round((o.fontSize?.subtext ?? OVERLAY_FONT_SIZE_DEFAULTS.subtext) * u);
  const tagPaddingX = 12 * u;
  const tagPaddingY = 8 * u;
  const tagPillHeight = tagSize + tagPaddingY * 2;
  const tagAdvance = tagPillHeight + 20 * u;

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.textAlign = horizontal;
  ctx.textBaseline = 'top';
  const tagText = o.tag?.toUpperCase();
  let headlineLines: string[] = [];
  if (o.headline) {
    ctx.font = `700 ${headlineSize}px ${OVERLAY_FONT}, sans-serif`;
    headlineLines = wrapLines(ctx, o.headline, W * 0.84);
  }
  let subtextLines: string[] = [];
  if (o.subtext) {
    ctx.font = `700 ${subtextSize}px ${OVERLAY_FONT}, sans-serif`;
    subtextLines = wrapLines(ctx, o.subtext, W * 0.8);
  }
  const tagHeight = tagText ? tagAdvance : 0;
  const headlineHeight = headlineLines.length ? headlineLines.length * headlineSize * 1.12 + 10 * u : 0;
  const subtextHeight = subtextLines.length ? subtextLines.length * (subtextSize + 22 * u) : 0;
  const blockHeight = tagHeight + headlineHeight + subtextHeight;
  // Top keeps the existing safe-zone default; center and bottom anchor the complete text block.
  let y = vertical === 'top' ? H * 0.11
    : vertical === 'center' ? (H - blockHeight) / 2
      : H * 0.89 - blockHeight;
  y = Math.max(4 * u, y);
  const boxX = (width: number) => horizontal === 'left' ? x : horizontal === 'right' ? x - width : x - width / 2;

  if (tagText) {
    ctx.font = `700 ${tagSize}px ${OVERLAY_FONT}, sans-serif`;
    const tw = ctx.measureText(tagText).width + tagPaddingX * 2;
    const s = Math.min(1, appear * 1.4);
    ctx.globalAlpha = fade * s;
    ctx.fillStyle = '#d22630';
    roundRect(ctx, boxX(tw), y, tw, tagPillHeight, tagPillHeight / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(tagText, x, y + tagPaddingY);
    y += tagAdvance;
  }
  if (o.headline) {
    ctx.font = `700 ${headlineSize}px ${OVERLAY_FONT}, sans-serif`;
    const scale = easeOutBack(Math.min(1, appear));
    ctx.globalAlpha = fade * Math.min(1, appear * 2);
    ctx.lineJoin = 'round';
    for (const line of headlineLines) {
      ctx.save();
      ctx.translate(x, y + headlineSize / 2);
      ctx.scale(scale, scale);
      ctx.lineWidth = 14 * u;
      ctx.strokeStyle = '#1a1416';
      ctx.strokeText(line, 0, -headlineSize / 2);
      ctx.fillStyle = '#ffd43b';
      ctx.fillText(line, 0, -headlineSize / 2);
      ctx.restore();
      y += headlineSize * 1.12;
    }
    y += 10 * u;
  }
  if (o.subtext) {
    ctx.font = `700 ${subtextSize}px ${OVERLAY_FONT}, sans-serif`;
    const a2 = Math.min(1, Math.max(0, (local - 250) / 300));
    ctx.globalAlpha = fade * a2;
    for (const line of subtextLines) {
      const tw = ctx.measureText(line).width + 32 * u;
      ctx.fillStyle = 'rgba(26,20,22,0.72)';
      roundRect(ctx, boxX(tw), y - 6 * u, tw, subtextSize + 16 * u, 12 * u);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(line, x, y + 2 * u);
      y += subtextSize + 22 * u;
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
