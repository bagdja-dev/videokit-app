// Batas sendi (overview §4.2): rentang rotasi wajar per sumbu. Pose di luar batas ditolak validator; clampPose()
// merapikan pose buatan AI (F4) agar siku/lutut tidak tertekuk ke arah yang mustahil.
import type { JointName, JointRotations, Vec3 } from '../types';

type Range = readonly [number, number];
/** [min, max] radian untuk x, y, z. Lengan kanan = cermin lengan kiri (z & y terbalik). */
const LEFT: Partial<Record<JointName, readonly [Range, Range, Range]>> = {
  hips: [[-0.6, 0.6], [-0.8, 0.8], [-0.35, 0.35]],
  spine: [[-0.5, 0.8], [-0.6, 0.6], [-0.4, 0.4]],
  chest: [[-0.5, 0.6], [-0.6, 0.6], [-0.4, 0.4]],
  neck: [[-0.5, 0.6], [-0.8, 0.8], [-0.4, 0.4]],
  head: [[-0.6, 0.7], [-0.9, 0.9], [-0.5, 0.5]],
  shoulderL: [[-0.3, 0.3], [-0.3, 0.3], [-0.2, 0.45]],
  upperArmL: [[-3.0, 0.9], [-1.2, 1.2], [-0.5, 2.8]],
  // siku hanya menekuk ke depan (x negatif). z longgar: lengan kapsul tanpa puntiran terlihat, sehingga tekuk ke
  // samping setara dengan tekuk normal setelah lengan atas berputar.
  lowerArmL: [[-2.5, 0.05], [-1.6, 1.6], [-1.8, 1.8]],
  handL: [[-1.0, 1.0], [-0.8, 0.8], [-0.8, 0.8]],
  upperLegL: [[-2.0, 0.6], [-0.6, 0.6], [-0.3, 0.9]],
  // lutut hanya menekuk ke belakang (x positif)
  lowerLegL: [[-0.05, 2.4], [-0.3, 0.3], [-0.2, 0.2]],
  footL: [[-0.8, 0.8], [-0.4, 0.4], [-0.3, 0.3]],
};

const mirror = (r: readonly [Range, Range, Range]): readonly [Range, Range, Range] =>
  [r[0], [-r[1][1], -r[1][0]], [-r[2][1], -r[2][0]]];

export const JOINT_LIMITS: Record<JointName, readonly [Range, Range, Range]> = {
  ...(LEFT as Record<JointName, readonly [Range, Range, Range]>),
  shoulderR: mirror(LEFT.shoulderL!), upperArmR: mirror(LEFT.upperArmL!), lowerArmR: mirror(LEFT.lowerArmL!), handR: mirror(LEFT.handL!),
  upperLegR: mirror(LEFT.upperLegL!), lowerLegR: mirror(LEFT.lowerLegL!), footR: mirror(LEFT.footL!),
};

const AXES = ['x', 'y', 'z'] as const;

/** Daftar pelanggaran batas: "lowerArmL.x = 0.80 (batas −2.50..0.05)". */
export function poseViolations(joints: JointRotations, tolerance = 1e-6): string[] {
  const out: string[] = [];
  for (const [name, r] of Object.entries(joints) as [JointName, Vec3][]) {
    const lim = JOINT_LIMITS[name];
    if (!lim) { out.push(`${name}: sendi tidak dikenal`); continue; }
    r.forEach((v, i) => {
      const [lo, hi] = lim[i]!;
      if (v < lo - tolerance || v > hi + tolerance) out.push(`${name}.${AXES[i]} = ${v.toFixed(2)} (batas ${lo.toFixed(2)}..${hi.toFixed(2)})`);
    });
  }
  return out;
}

export function clampPose(joints: JointRotations): JointRotations {
  const out: JointRotations = {};
  for (const [name, r] of Object.entries(joints) as [JointName, Vec3][]) {
    const lim = JOINT_LIMITS[name];
    if (!lim) continue;
    out[name] = [0, 1, 2].map((i) => Math.min(lim[i]![1], Math.max(lim[i]![0], r[i]!))) as unknown as Vec3;
  }
  return out;
}

/** Versi di tempat untuk keluaran solver (spring bisa sedikit melewati batas saat overshoot). */
export function clampInPlace(joints: Record<JointName, [number, number, number]>): void {
  for (const name of Object.keys(joints) as JointName[]) {
    const lim = JOINT_LIMITS[name];
    const r = joints[name];
    for (let i = 0; i < 3; i++) r[i] = Math.min(lim[i]![1], Math.max(lim[i]![0], r[i]!));
  }
}
