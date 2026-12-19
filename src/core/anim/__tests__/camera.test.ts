// Kamera aman dari pilihan shot sutradara AI (frame rusak dari storyboard "HRD Wawancara HRD", env_ruang_rapat).
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cameraPose, lineBlocked, type ActorAnchor } from '../camera';
import { BASE_HEIGHT, HEAD_RADIUS } from '../character/build';
import type { CameraSpec } from '../types';

const ASPECT = 9 / 16;
const WIDE = { center: new Vector3(0, 0.6, -0.8), viewHeight: 2.4 };
const deg = (d: number) => (d * Math.PI) / 180;

function anchor(x: number, z: number, yawDeg: number, seated: boolean, h = BASE_HEIGHT): ActorAnchor {
  const drop = seated ? 0.3 : 0;
  return { base: new Vector3(x, -drop, z), height: h, headY: h * 0.835 - drop, yaw: deg(yawDeg) };
}

// Posisi dari catalog env_ruang_rapat: kepala_meja (0,-1.75), kiri_1 (-0.95,-1.15) rot 60°, ujung_meja (0,0.35).
const anchors = new Map<string, ActorAnchor>([
  ['bowo', anchor(0, -1.75, 0, true, BASE_HEIGHT * 1.1)],
  ['sari', anchor(-0.95, -1.15, 60, true)],
  ['dimas', anchor(0, 0.35, -74, false)],
]);

const pose = (camera: CameraSpec, map = anchors) => cameraPose({ startMs: 0, endMs: 3000, camera }, 0, map, WIDE, ASPECT);
const headOf = (a: ActorAnchor) => new Vector3(a.base.x, a.headY, a.base.z);

describe('kamera: penghalang & posisi', () => {
  it('closeup Mbak Sari tidak tertutup Dimas yang berdiri di garis bidik', () => {
    const p = pose({ preset: 'closeup', target: 'sari' });
    expect(lineBlocked(p.position, p.target, anchors, new Set(['sari']))).toBe(false);
  });

  it('tokoh lain berdiri tepat di depan wajah subjek: kamera berputar sampai pandangan bersih', () => {
    const solo = new Map([['x', anchor(0, -1, 0, false)]]);
    const crowd = new Map([...solo, ['y', anchor(0, 0.4, 180, false)]]);
    const planned = pose({ preset: 'closeup', target: 'x' }, solo);
    expect(lineBlocked(planned.position, planned.target, crowd, new Set(['x']))).toBe(true);
    const dodged = pose({ preset: 'closeup', target: 'x' }, crowd);
    expect(lineBlocked(dodged.position, dodged.target, crowd, new Set(['x']))).toBe(false);
    expect(dodged.position.distanceTo(planned.position)).toBeGreaterThan(0.05);
  });

  it('closeup tokoh yang membelakangi penonton: kamera ke depan wajahnya bila masih di dalam ruangan', () => {
    // Kasus "Satu Tangki Empat Merek": Dimas di ujung_meja menghadap Pak Bowo di kepala_meja (belakang).
    const solo = new Map([['x', { ...anchor(0, 0.35, 180, false), faceYaw: deg(170) }]]);
    const room = { back: -2.1, halfWidth: 2.9 };
    const inside = cameraPose({ startMs: 0, endMs: 1000, camera: { preset: 'closeup', target: 'x' } }, 0, solo, { ...WIDE, room }, ASPECT);
    expect(inside.position.z).toBeLessThan(0.35 - 0.5);
    expect(inside.position.z).toBeGreaterThan(room.back + 0.3);
    // Tanpa ruang di belakang (dinding dekat): kembali ke sisi penonton.
    const tight = cameraPose({ startMs: 0, endMs: 1000, camera: { preset: 'closeup', target: 'x' } }, 0, solo, { ...WIDE, room: { back: 0, halfWidth: 2.9 } }, ASPECT);
    expect(tight.position.z).toBeGreaterThan(0.35);
  });

  it('closeup tepat di depan wajah: mengikuti arah wajah (badan + toleh kepala), bukan setengah ke depan panggung', () => {
    const face = deg(50);
    const solo = new Map([['x', { ...anchor(0, -1, 30, false), faceYaw: face }]]);
    const p = pose({ preset: 'closeup', target: 'x' }, solo);
    const dir = p.position.clone().sub(p.target).setY(0).normalize();
    expect(Math.abs(Math.atan2(dir.x, dir.z) - face)).toBeLessThan(deg(2));
  });

  it('tokoh menghadap ke belakang panggung: kamera tetap di sisi penonton', () => {
    const back = new Map([['x', anchor(0, -1, 180, false)]]);
    const p = pose({ preset: 'medium', target: 'x' }, back);
    expect(p.position.z).toBeGreaterThan(-1 + 0.5);
  });

  it('over_shoulder: kepala tokoh depan hanya di tepi bingkai, tidak memenuhi layar', () => {
    const p = pose({ preset: 'over_shoulder', from: 'bowo', target: 'sari' });
    const bowo = anchors.get('bowo')!;
    const head = headOf(bowo);
    const axis = p.target.clone().sub(p.position).normalize();
    const toHead = head.clone().sub(p.position);
    const dist = toHead.length();
    const off = Math.acos(axis.dot(toHead.normalize()));
    const radius = Math.asin(Math.min(1, (bowo.height * (HEAD_RADIUS / BASE_HEIGHT) * 1.2) / dist));
    const halfWidth = Math.atan(Math.tan(deg(15)) * ASPECT);
    // Pusat kepala di luar/ di tepi setengah lebar bingkai dan ukurannya kecil → subjek tetap terlihat.
    expect(off).toBeGreaterThan(halfWidth);
    expect(radius).toBeLessThan(deg(8));
    expect(dist).toBeGreaterThan(bowo.height * 0.5);
  });
});
