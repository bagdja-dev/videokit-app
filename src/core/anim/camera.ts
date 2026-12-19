// Kamera preset (overview §4.4): framing dihitung dari posisi tokoh (bukan angka meter tetap) + gerak per shot.
// Fungsi murni dari waktu → deterministik. 9:16 sempit → lebar bingkai yang biasanya menentukan jarak.
import { Vector3 } from 'three';
import type { CompiledShot } from './timeline';
import { BASE_HEIGHT, HEAD_RADIUS } from './character/build';
import type { CameraSpec } from './types';

export const CAMERA_FOV = 30;

export interface ActorAnchor {
  /** Posisi kaki (dunia) pada saat ini. */
  base: Vector3;
  height: number;
  /** Tinggi pusat kepala (dunia) — turun saat duduk. */
  headY: number;
  /** Arah hadap badan (radian, rotasi Y). */
  yaw: number;
  /** Arah wajah (badan + toleh kepala ke sasaran pandang). Kosong = sama dengan badan. */
  faceYaw?: number;
}

export interface CameraPose { position: Vector3; target: Vector3; fov: number }

/** Batas ruangan lokasi: dinding belakang (z) & setengah lebar (x). Ruangan terbuka ke arah penonton (+z). */
export interface RoomBounds { back: number; halfWidth: number }

export interface WideFrame { center: Vector3; viewHeight: number; room?: RoomBounds }

/** Kamera di dalam ruangan dengan jarak aman dari dinding. */
function inRoom(p: Vector3, room: RoomBounds | undefined): boolean {
  return !!room && p.z > room.back + 0.3 && Math.abs(p.x) < room.halfWidth - 0.2;
}

const smooth = (u: number) => u * u * (3 - 2 * u);
const TAN = Math.tan((CAMERA_FOV * Math.PI) / 360);

/** Ukuran bingkai minimum relatif tinggi tokoh: [lebar, tinggi, titik pusat di bawah kepala (×tinggi), elevasi]. */
const FRAMES = {
  medium: [0.8, 0.95, 0.255, 0.16],
  closeup: [0.52, 0.55, 0.095, 0.08],
  extreme_closeup: [0.36, 0.34, 0.02, 0.04],
  low_angle: [0.85, 1.05, 0.3, -0.3],
} as const;

/** Radius kepala + rambut relatif tinggi tokoh (gaya mainan: kepala besar). */
const HEAD_R = (HEAD_RADIUS / BASE_HEIGHT) * 1.2;
/** Radius badan (bahu/lengan) relatif tinggi tokoh, untuk cek penghalang. */
const BODY_R = 0.2;
/** Kamera tidak boleh ke belakang panggung (dinding latar di −z): komponen z arah kamera minimum. */
const MIN_DIR_Z = 0.25;
/** Putaran alternatif (derajat) bila tokoh lain menghalangi subjek, urut dari yang paling dekat ke rencana. */
const DODGE_DEG = [0, 20, -20, 40, -40, 60, -60];

/** Jarak titik ke sumbu tegak tokoh (dari kaki sampai atas kepala) — tokoh didekati sebagai silinder + bola kepala. */
function hitsActor(p: Vector3, a: ActorAnchor, pad: number): boolean {
  const head = new Vector3(a.base.x, a.headY, a.base.z);
  if (p.distanceTo(head) < a.height * HEAD_R + pad) return true;
  const horiz = Math.hypot(p.x - a.base.x, p.z - a.base.z);
  return p.y >= a.base.y && p.y <= a.headY && horiz < a.height * BODY_R + pad;
}

/** Apakah tokoh lain (selain `skip`) berada di antara kamera dan subjek, atau kamera berada di dalam tubuhnya. */
export function lineBlocked(position: Vector3, target: Vector3, anchors: Map<string, ActorAnchor>, skip: ReadonlySet<string>): boolean {
  const seg = target.clone().sub(position);
  const p = new Vector3();
  for (const [id, a] of anchors) {
    if (skip.has(id)) continue;
    // Sampai 85% jalan: bagian akhir dekat subjek boleh bersinggungan (tokoh bersebelahan).
    for (let i = 0; i <= 17; i++) {
      p.copy(position).addScaledVector(seg, i / 20);
      if (hitsActor(p, a, 0.02)) return true;
    }
  }
  return false;
}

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
  wide: WideFrame, aspect: number,
): CameraPose {
  const cam: CameraSpec = shot.camera;
  const all = [...anchors.values()];
  const a = cam.target ? anchors.get(cam.target) : undefined;
  let center: Vector3, viewH: number, elev: number, dir: Vector3;
  /** Closeup boleh dari sisi belakang panggung (tokoh membelakangi penonton) selama kamera masih di dalam ruangan. */
  const faceShot = !!a && (cam.preset === 'closeup' || cam.preset === 'extreme_closeup');

  if (cam.preset === 'over_shoulder' && a) {
    const fromId = cam.from && cam.from !== cam.target ? cam.from : [...anchors.keys()].find((k) => k !== cam.target);
    const f = fromId ? anchors.get(fromId) : undefined;
    if (f) return adjustOts(overShoulder(a, f, tMs, shot, cam), cam);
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
    const face = a.faceYaw ?? a.yaw;
    // Closeup: tepat di depan wajah (arah kepala menoleh, bukan arah badan). Shot lebih lebar: dari depan panggung,
    // diputar ke arah wajah agar tetap terlihat.
    dir = faceShot
      ? new Vector3(Math.sin(face), 0, Math.cos(face))
      : new Vector3(Math.sin(face) * 0.7, 0, 0.6 + Math.cos(face) * 0.7).normalize();
    // Shot lebar dari tokoh yang menghadap ke belakang panggung: tetap dari sisi penonton (closeup diperiksa di bawah).
    if (!faceShot && dir.z < MIN_DIR_Z) { dir.z = MIN_DIR_Z; dir.normalize(); }
  }

  // Penyetelan manual (AS-D17): putar, naik/turun, maju/mundur relatif subjek.
  if (cam.orbit) dir.applyAxisAngle(UP, rad(cam.orbit));
  if (cam.tilt) elev += Math.tan(rad(cam.tilt));
  if (cam.zoom) viewH /= cam.zoom;

  const u = Math.min(1, Math.max(0, (tMs - shot.startMs) / Math.max(1, shot.endMs - shot.startMs)));
  const k = cam.intensity ?? 0.5;
  if (cam.motion === 'slow_zoom_in') viewH *= 1 - 0.16 * smooth(u);
  if (cam.motion === 'slow_zoom_out') viewH *= 0.86 + 0.14 * smooth(u);
  if (cam.motion === 'orbit') dir.applyAxisAngle(UP, (u - 0.5) * 0.7 * k);
  const dist = viewH / 2 / TAN;
  const placeAt = (d: Vector3) => { const p = center.clone().addScaledVector(d, dist); p.y = center.y + dist * elev; return p; };
  const allowed = (d: Vector3) => d.z >= MIN_DIR_Z || (faceShot && inRoom(placeAt(d), wide.room));
  // Closeup dari belakang panggung yang menembus dinding: kembali ke sisi penonton.
  if (!allowed(dir)) { dir.z = MIN_DIR_Z; dir.normalize(); }
  // Shot bersubjek: bila tokoh lain menghalangi, putar kamera sedikit (tetap di sisi penonton).
  // Orbit manual = pilihan pengguna (terlihat di pratinjau), jadi tidak diputar lagi.
  if (cam.orbit === undefined && a && cam.target && cam.preset !== 'wide' && cam.preset !== 'top_down' && cam.preset !== 'over_shoulder') {
    dir = dodge(dir, placeAt, allowed, center, anchors, cam.target);
  }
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
  if (cam.shift) {
    target.addScaledVector(right, cam.shift[0] * viewH * 0.5);
    target.y += cam.shift[1] * viewH * 0.5;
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
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Penyetelan manual untuk over_shoulder: putar/naik/zoom di sekitar subjek, geser bingkai. */
function adjustOts(pose: CameraPose, cam: CameraSpec): CameraPose {
  if (!cam.orbit && !cam.tilt && !cam.zoom && !cam.shift) return pose;
  const { target } = pose;
  const rel = pose.position.clone().sub(target);
  if (cam.orbit) rel.applyAxisAngle(UP, rad(cam.orbit));
  const dist = rel.length();
  if (cam.tilt) rel.y += Math.tan(rad(cam.tilt)) * Math.hypot(rel.x, rel.z);
  if (cam.zoom) rel.multiplyScalar(1 / cam.zoom);
  const t = target.clone();
  if (cam.shift) {
    const viewH = 2 * dist * TAN;
    const right = new Vector3(rel.z, 0, -rel.x).normalize();
    t.addScaledVector(right, cam.shift[0] * viewH * 0.5);
    t.y += cam.shift[1] * viewH * 0.5;
  }
  const position = t.clone().add(rel);
  position.y = Math.max(0.12, position.y);
  return { position, target: t, fov: pose.fov };
}

function dodge(
  dir: Vector3, placeAt: (d: Vector3) => Vector3, allowed: (d: Vector3) => boolean, center: Vector3,
  anchors: Map<string, ActorAnchor>, subject: string,
): Vector3 {
  const skip = new Set([subject]);
  for (const deg of DODGE_DEG) {
    const d = dir.clone().applyAxisAngle(UP, (deg * Math.PI) / 180);
    if (!allowed(d)) continue;
    if (!lineBlocked(placeAt(d), center, anchors, skip)) return d;
  }
  return dir;
}

/** Sudut (radian) pusat kepala `f` dari sumbu bidik: sedikit di luar setengah lebar bingkai 9:16 (±8,5°). */
const OTS_HEAD_ANGLE = (10 * Math.PI) / 180;
/** Radius sudut kepala `f` di layar: cukup kecil agar hanya tepi kepala/bahu yang masuk bingkai. */
const OTS_HEAD_SIZE = (7 * Math.PI) / 180;

/**
 * Dari balik bahu `f` ke wajah `a`; bahu/kepala `f` hanya muncul di tepi bingkai. Jarak dihitung dari ukuran kepala
 * (bukan meter tetap), karena bingkai 9:16 sempit dan kepala gaya mainan besar: kamera terlalu dekat = layar penuh kepala.
 */
function overShoulder(a: ActorAnchor, f: ActorAnchor, tMs: number, shot: CompiledShot, cam: CameraSpec): CameraPose {
  const head = new Vector3(f.base.x, f.headY, f.base.z);
  const target = new Vector3(a.base.x, a.headY - a.height * 0.12, a.base.z);
  const toA = target.clone().sub(head).setY(0);
  if (toA.lengthSq() < 1e-6) toA.set(0, 0, 1);
  toA.normalize();
  // Bahu kiri/kanan dipilih agar kamera condong ke sisi penonton (+z).
  let side = new Vector3(toA.z, 0, -toA.x);
  if (side.z < 0) side = side.negate();
  const back = (f.height * HEAD_R) / Math.sin(OTS_HEAD_SIZE);
  // Titik di samping kepala f yang dilewati garis bidik; kamera di belakangnya, searah garis dari subjek.
  const pass = head.clone().addScaledVector(side, back * Math.tan(OTS_HEAD_ANGLE)).add(new Vector3(0, f.height * 0.05, 0));
  const position = pass.clone().addScaledVector(pass.clone().sub(target).normalize(), back);
  if (cam.motion === 'slow_zoom_in') {
    const u = Math.min(1, Math.max(0, (tMs - shot.startMs) / Math.max(1, shot.endMs - shot.startMs)));
    position.lerp(pass, 0.25 * smooth(u));
  }
  position.y = Math.max(0.12, position.y);
  return { position, target, fov: CAMERA_FOV };
}
