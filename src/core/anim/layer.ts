// Renderer lapisan `anim_scene` untuk compositor worker: episode JSON → AnimStage di OffscreenCanvas per frame.
import type { AnimSceneLayer } from '@/core/render/types';
import { drawOverlay, loadOverlayFont } from './overlay';
import { AnimStage } from './stage';
import type { AnimEpisode } from './types';

type Ctx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface AnimLayerRenderer {
  canvas: OffscreenCanvas;
  active: (tMs: number) => boolean;
  render: (tMs: number) => void;
  /** Teks overlay scene (headline/subtext) di atas adegan — dipanggil setelah kanvas digambar. */
  drawOverlay: (ctx: Ctx2D, tMs: number, W: number, H: number) => void;
  dispose: () => void;
}

export async function createAnimLayer(layer: AnimSceneLayer, json: ArrayBuffer, W: number, H: number): Promise<AnimLayerRenderer> {
  const episode = JSON.parse(new TextDecoder().decode(json)) as AnimEpisode;
  const canvas = new OffscreenCanvas(W, H);
  const stage = new AnimStage(canvas, { width: W, height: H });
  const compiled = stage.load(episode);
  if (compiled.scenes.some((s) => s.overlay)) await loadOverlayFont();
  return {
    canvas,
    active: (tMs) => tMs >= layer.start_ms && tMs < layer.end_ms,
    render: (tMs) => stage.renderAt(tMs - layer.start_ms),
    drawOverlay: (ctx, tMs, w, h) => drawOverlay(ctx, compiled, tMs - layer.start_ms, w, h),
    dispose: () => stage.dispose(),
  };
}
