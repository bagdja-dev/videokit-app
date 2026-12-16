// Kamera preset (overview §4.4): framing dihitung dari posisi tokoh (bukan angka meter tetap) + gerak per shot.
// Fungsi murni dari waktu → deterministik.
import { Vector3 } from 'three';
import type { CompiledShot } from './timeline';
import type { CameraSpec } from './types';

export const CAMERA_FOV = 30;

export interface ActorAnchor {
  /** Posisi kaki (dunia). */
  base: Vector3;
  height: number;
  /** Arah hadap (radian, rotasi Y). */
  yaw: number;
}

export interface CameraPose { position: Vector3; target: Vector3; fov: number }

const smooth = (u: number) => u * u * (3 - 2 * u);

export function cameraPose(
  shot: CompiledShot, tMs: number, anchors: Map<string, ActorAnchor>,
  wide: { center: Vector3; viewHeight: number }, aspect: number,
): CameraPose {
  const cam: CameraSpec = shot.camera;
  const a = cam.target ? anchors.get(cam.target) : undefined;
  let center: Vector3, viewH: number, elev: number, dir: Vector3;
  if (cam.preset === 'wide' || !a) {
    // Muat semua tokoh di scene (9:16 sempit → lebar menentukan), atau pusat lokasi bila tanpa tokoh.
    const list = [...anchors.values()];
    if (list.length) {
      const xs = list.map((x) => x.base.x), zs = list.map((x) => x.base.z);
      const tall = Math.max(...list.map((x) => x.height));
      const span = Math.max(...xs) - Math.min(...xs);
      center = new Vector3((Math.max(...xs) + Math.min(...xs)) / 2, tall * 0.55, zs.reduce((p, q) => p + q, 0) / zs.length);
      viewH = Math.max(tall * 1.5, (span + tall * 0.75) / aspect);
    } else {
      center = wide.center.clone();
      viewH = wide.viewHeight;
    }
    elev = 0.3;
    dir = new Vector3(0, 0, 1);
  } else {
    // Ukuran bingkai minimum (lebar & tinggi relatif tinggi tokoh); 9:16 → lebar yang biasanya menentukan.
    const close = cam.preset === 'closeup';
    const needW = a.height * (close ? 0.52 : 0.8), needH = a.height * (close ? 0.55 : 0.95);
    viewH = Math.max(needH, needW / aspect);
    center = a.base.clone().add(new Vector3(0, a.height * (close ? 0.74 : 0.58), 0));
    elev = close ? 0.08 : 0.16;
    // Dari depan panggung, diputar ke arah hadap tokoh agar wajahnya terlihat.
    dir = new Vector3(Math.sin(a.yaw) * 0.7, 0, 0.6 + Math.cos(a.yaw) * 0.7).normalize();
  }
  // Bidang pandang vertikal harus juga muat secara horizontal (9:16 sempit).
  const u = Math.min(1, Math.max(0, (tMs - shot.startMs) / Math.max(1, shot.endMs - shot.startMs)));
  if (cam.motion === 'slow_zoom_in') viewH *= 1 - 0.16 * smooth(u);
  if (cam.motion === 'slow_zoom_out') viewH *= 0.86 + 0.14 * smooth(u);
  const dist = viewH / 2 / Math.tan((CAMERA_FOV * Math.PI) / 360);
  const offset = dir.clone().multiplyScalar(dist);
  offset.y = dist * elev;
  const target = center.clone();
  if (cam.motion === 'shake') {
    const k = (cam.intensity ?? 0.4) * viewH * 0.012;
    const t = tMs / 1000;
    const decay = Math.max(0, 1 - u * 1.6);
    target.x += (Math.sin(t * 37.1) + Math.sin(t * 23.3)) * k * decay;
    target.y += (Math.sin(t * 31.7) + Math.sin(t * 19.9)) * k * decay;
  }
  return { position: center.clone().add(offset), target, fov: CAMERA_FOV };
}
