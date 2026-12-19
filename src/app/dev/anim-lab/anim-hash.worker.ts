// Uji determinisme F0: render episode di worker (OffscreenCanvas WebGL) untuk daftar frame (urutan bebas, untuk
// menguji lompat/mundur waktu) → hash piksel per frame. Worker berbeda dengan masukan sama harus identik.
import { AnimStage } from '@/core/anim/stage';
import type { AnimEpisode } from '@/core/anim/types';

interface Req { episode: AnimEpisode; W: number; H: number; fps: number; frames: number[] }

async function sha(data: Uint8ClampedArray): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', data as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

self.onmessage = async (e: MessageEvent<Req>) => {
  try {
    const { episode, W, H, fps, frames } = e.data;
    const t0 = performance.now();
    const canvas = new OffscreenCanvas(W, H);
    const stage = new AnimStage(canvas, { width: W, height: H });
    stage.load(episode);
    const loadMs = performance.now() - t0;
    const copy = new OffscreenCanvas(W, H);
    const cx = copy.getContext('2d', { willReadFrequently: true })!;
    const hashes: Record<number, string> = {};
    let renderMs = 0;
    for (const f of frames) {
      const t1 = performance.now();
      stage.renderAt((f * 1000) / fps);
      cx.drawImage(canvas, 0, 0);
      const px = cx.getImageData(0, 0, W, H).data;
      renderMs += performance.now() - t1;
      hashes[f] = await sha(px);
    }
    stage.dispose();
    (self as unknown as Worker).postMessage({ ok: true, hashes, loadMs, msPerFrame: renderMs / frames.length });
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
};
