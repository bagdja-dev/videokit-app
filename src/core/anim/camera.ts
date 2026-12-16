// Kamera preset (overview §4.4): framing dihitung dari posisi tokoh (bukan angka meter tetap) + gerak per shot.
// Fungsi murni dari waktu → deterministik. 9:16 sempit → lebar bingkai yang biasanya menentukan jarak.
import { Vector3 } from 'three';
import type { CompiledShot } from './timeline';
import type { CameraSpec } from './types';

export const CAMERA_FOV = 30;

export interface ActorAnchor {
  /** Posisi kaki (dunia) pada saat ini. */
  base: Vector3;
  height: number;
  /** Tinggi pusat kepala (dunia) — turun saat duduk. */
  headY: number;
  /** Arah hadap (radian, rotasi Y). */
  yaw: number;
}

export interface CameraPose { position: Vector3; target: Vector3; fov: number }

const smooth = (u: number) => u * u * (3 - 2 * u);
const TAN = Math.tan((CAMERA_FOV * Math.PI) / 360);

/** Ukuran bingkai minimum relatif tinggi tokoh: [lebar, tinggi, titik pusat di bawah kepala (×tinggi), elevasi]. */
const FRAMES = {
  medium: [0.8, 0.95, 0.255, 0.16],
  closeup: [0.52, 0.55, 0.095, 0.08],
  extreme_closeup: [0.36, 0.34, 0.02, 0.04],
  low_angle: [0.85, 1.05, 0.3, -0.3],
} as const;

function fitAll(anchors: ActorAnchor[], aspect: number): { center: Vector3; viewH: number } {
  const xs = anchors.map((x) => x.base.x), zs = anchors.map((x) => x.base.z);
  const tall = Math.max(...anchors.map((x) => x.height));
  const top = Math.max(...anchors.map((x) => x.headY));
  const span = Math.max(...xs) - Math.min(...xs);
  const center = new Vector3((Math.max(...xs) + Math.min(...xs)) / 2, Math.min(tall * 0.55, top * 0.66), zs.reduce((p, q) => p + q, 0) / zs.length);
  return { center, viewH: Math.max(tall * 1.5, (span + tall * 0.75) / aspect) };
}

export function cameraPose(
  shot: CompiledShot, tMs: number, anchors: Map<string, ActorAnchor>,
  wide: { center: Vector3; viewHeight: number }, aspect: number,
): CameraPose {
  const cam: CameraSpec = shot.camera;
  const all = [...anchors.values()];
  const a = cam.target ? anchors.get(cam.target) : undefined;
  let center: Vector3, viewH: number, elev: number, dir: Vector3;

  if (cam.preset === 'over_shoulder' && a) {
    const fromId = cam.from && cam.from !== cam.target ? cam.from : [...anchors.keys()].find((k) => k !== cam.target);
    const f = fromId ? anchors.get(fromId) : undefined;
    if (f) return overShoulder(a, f, tMs, shot, cam);
  }
  if (cam.preset === 'wide' || cam.preset === 'top_down' || !a || cam.preset === 'over_shoulder') {
    if (all.length) ({ center, viewH } = fitAll(all, aspect));
    else { center = wide.center.clone(); viewH = wide.viewHeight; }
    elev = 0.3;
    dir = new Vector3(0, 0, 1);
    if (cam.preset === 'top_down') { elev = 1.7; viewH *= 1.15; center.y *= 0.4; }
  } else {
    const [fw, fh, below, e] = FRAMES[cam.preset as keyof typeof FRAMES] ?? FRAMES.medium;
    viewH = Math.max(a.height * fh, (a.height * fw) / aspect);
    center = new Vector3(a.base.x, a.headY - a.height * below, a.base.z);
    elev = e;
    // Dari depan panggung, diputar ke arah hadap tokoh agar wajahnya terlihat.
    dir = new Vector3(Math.sin(a.yaw) * 0.7, 0, 0.6 + Math.cos(a.yaw) * 0.7).normalize();
  }

  const u = Math.min(1, Math.max(0, (tMs - shot.startMs) / Math.max(1, shot.endMs - shot.startMs)));
  const k = cam.intensity ?? 0.5;
  if (cam.motion === 'slow_zoom_in') viewH *= 1 - 0.16 * smooth(u);
  if (cam.motion === 'slow_zoom_out') viewH *= 0.86 + 0.14 * smooth(u);
  if (cam.motion === 'orbit') dir.applyAxisAngle(UP, (u - 0.5) * 0.7 * k);
  const dist = viewH / 2 / TAN;
  const offset = dir.clone().multiplyScalar(dist);
  offset.y = dist * elev;
  const target = center.clone();
  const right = new Vector3(dir.z, 0, -dir.x);
  if (cam.motion === 'pan') target.addScaledVector(right, (smooth(u) - 0.5) * viewH * 0.3 * k);
  if (cam.motion === 'whip_to') {
    // Sapuan cepat di awal shot lalu berhenti tepat di subjek.
    const ms = tMs - shot.startMs;
    const w = ms < 320 ? 1 - smooth(ms / 320) : 0;
    target.addScaledVector(right, w * viewH * 1.1);
  }
  const position = target.clone().add(offset);
  if (cam.motion === 'shake') {
    const amp = k * viewH * 0.024;
    const t = tMs / 1000;
    const decay = Math.max(0, 1 - u * 1.6);
    target.x += (Math.sin(t * 37.1) + Math.sin(t * 23.3)) * amp * 0.5 * decay;
    target.y += (Math.sin(t * 31.7) + Math.sin(t * 19.9)) * amp * 0.5 * decay;
  }
  position.y = Math.max(0.12, position.y);
  return { position, target, fov: CAMERA_FOV };
}

const UP = new Vector3(0, 1, 0);

/** Dari balik bahu `f` ke wajah `a`; bahu `f` terlihat di tepi bingkai. */
function overShoulder(a: ActorAnchor, f: ActorAnchor, tMs: number, shot: CompiledShot, cam: CameraSpec): CameraPose {
  const toA = new Vector3(a.base.x - f.base.x, 0, a.base.z - f.base.z);
  const d = Math.max(0.3, toA.length());
  toA.normalize();
  // Bahu kiri/kanan dipilih agar kamera condong ke sisi penonton (+z).
  let side = new Vector3(toA.z, 0, -toA.x);
  if (side.z < 0) side = side.negate();
  const position = new Vector3(f.base.x, f.headY + f.height * 0.04, f.base.z)
    .addScaledVector(toA, -Math.min(0.75, 0.35 + d * 0.25))
    .addScaledVector(side, f.height * 0.24);
  const target = new Vector3(a.base.x, a.headY - a.height * 0.12, a.base.z).addScaledVector(side, -f.height * 0.06);
  if (cam.motion === 'slow_zoom_in') {
    const u = Math.min(1, Math.max(0, (tMs - shot.startMs) / Math.max(1, shot.endMs - shot.startMs)));
    position.lerp(target, 0.15 * smooth(u));
  }
  return { position, target, fov: CAMERA_FOV };
}
