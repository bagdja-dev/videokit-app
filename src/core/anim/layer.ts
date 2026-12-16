// Renderer lapisan `anim_scene` untuk compositor worker: episode JSON → AnimStage di OffscreenCanvas per frame.
import type { AnimSceneLayer } from '@/core/render/types';
import { AnimStage } from './stage';
import type { AnimEpisode } from './types';

export interface AnimLayerRenderer {
  canvas: OffscreenCanvas;
  active: (tMs: number) => boolean;
  render: (tMs: number) => void;
  dispose: () => void;
}

export async function createAnimLayer(layer: AnimSceneLayer, json: ArrayBuffer, W: number, H: number): Promise<AnimLayerRenderer> {
  const episode = JSON.parse(new TextDecoder().decode(json)) as AnimEpisode;
  const canvas = new OffscreenCanvas(W, H);
  const stage = new AnimStage(canvas, { width: W, height: H });
  stage.load(episode);
  return {
    canvas,
    active: (tMs) => tMs >= layer.start_ms && tMs < layer.end_ms,
    render: (tMs) => stage.renderAt(tMs - layer.start_ms),
    dispose: () => stage.dispose(),
  };
}
