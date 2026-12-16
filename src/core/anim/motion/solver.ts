// Solver gerak (overview §4.2, P3/P4): pose kunci → target per sendi → spring per sendi (follow-through, overshoot)
// → lapisan prosedural (napas, goyang, kedip, anggukan saat bicara, tatapan) → keadaan tokoh pada waktu t.
// Deterministik: integrasi spring pada grid waktu tetap 1/240 dtk dari awal scene; mundur waktu = simulasi ulang.
import type { CompiledActor } from '../timeline';
import type { Ease, Expression, JointName, JointRotations, Vec3, Viseme } from '../types';
import { JOINTS } from '../types';
import { gestureById, poseById } from './library';

export const SOLVER_HZ = 240;
const DT = 1 / SOLVER_HZ;
const NJ = JOINTS.length;
const CH = NJ * 3; // kanal rotasi
const ROOT = CH; // 3 kanal root (x, y, z) setelah rotasi
const NCH = CH + 3;
const J = Object.fromEntries(JOINTS.map((j, i) => [j, i])) as Record<JointName, number>;

/** Frekuensi (Hz) & rasio redaman spring per sendi. Ujung (kepala, tangan) lebih lambat → follow-through. */
const SPRING: Record<JointName, [number, number]> = {
  hips: [5.5, 0.8], spine: [5, 0.7], chest: [4.5, 0.62], neck: [4, 0.58], head: [3.4, 0.52],
  shoulderL: [5, 0.7], upperArmL: [3.9, 0.55], lowerArmL: [3.4, 0.5], handL: [3, 0.48],
  shoulderR: [5, 0.7], upperArmR: [3.9, 0.55], lowerArmR: [3.4, 0.5], handR: [3, 0.48],
  upperLegL: [6, 0.8], lowerLegL: [6, 0.8], footL: [6, 0.8],
  upperLegR: [6, 0.8], lowerLegR: [6, 0.8], footR: [6, 0.8],
};
const ROOT_SPRING: [number, number] = [4, 0.85];
/** Porsi arah pandang yang diambil kepala+badan (sisanya mata). */
const LOOK_BODY = 0.42;

export interface ActorFrame {
  /** Rotasi per sendi (radian). */
  joints: Record<JointName, [number, number, number]>;
  /** Geser relatif arah hadap tokoh (meter). */
  root: [number, number, number];
  /** Skala vertikal badan (squash & stretch), volume dijaga di renderer. */
  stretch: number;
  expression: Expression;
  mouth: Viseme;
  /** 0 = mata terbuka, 1 = tertutup. */
  blink: number;
  /** Arah pandang mata relatif kepala, −1..1. */
  gaze: [number, number];
}

/** Arah (yaw, pitch radian, relatif arah hadap tokoh) dari kepala tokoh ke target pada waktu t (detik scene). */
export type LookResolver = (target: string, tSec: number) => [number, number];

interface Key { t: number; v: Float64Array; ease: Ease }

const ease = (e: Ease, u: number): number => {
  switch (e) {
    case 'linear': return u;
    case 'in': return u * u * u;
    case 'out': return 1 - (1 - u) ** 3;
    case 'snap': return 1 - (1 - Math.min(1, u * 1.6)) ** 4;
    case 'hold': return u < 1 ? 0 : 1;
    default: return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
  }
};

function poseVec(joints: JointRotations | undefined): Float64Array {
  const v = new Float64Array(CH);
  if (joints) for (const [name, r] of Object.entries(joints) as [JointName, Vec3][]) {
    const i = J[name] * 3;
    v[i] = r[0]; v[i + 1] = r[1]; v[i + 2] = r[2];
  }
  return v;
}

function sample(keys: Key[], t: number, out: Float64Array): void {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1]!.t <= t) i++;
  const a = keys[i]!;
  const b = keys[i + 1];
  if (!b || t <= a.t) { out.set(a.v); return; }
  const u = ease(b.ease, (t - a.t) / (b.t - a.t));
  for (let c = 0; c < out.length; c++) out[c] = a.v[c]! + (b.v[c]! - a.v[c]!) * u;
}

/** Bangun lintasan pose & root dari daftar gesture (gesture baru memotong yang lama di titik mulainya). */
export function buildTracks(gestures: CompiledActor['gestures']): { pose: Key[]; root: Key[] } {
  const rest = poseVec(poseById.get('pose_netral')!.joints);
  let pose: Key[] = [{ t: 0, v: rest, ease: 'linear' }];
  let root: Key[] = [{ t: 0, v: new Float64Array(3), ease: 'linear' }];
  const tmp = new Float64Array(CH);
  const tmpR = new Float64Array(3);
  for (const g of gestures) {
    const def = gestureById.get(g.gesture);
    if (!def) continue;
    const S = g.start;
    sample(pose, S, tmp);
    pose = pose.filter((k) => k.t < S);
    pose.push({ t: S, v: tmp.slice(), ease: 'linear' });
    let last: Float64Array = tmp.slice();
    let lastAt = 0;
    for (const k of def.keys) {
      if (k.at <= 0) continue; // key awal = pose saat ini
      last = poseVec(poseById.get(k.pose)?.joints);
      lastAt = k.at;
      pose.push({ t: S + k.at, v: last, ease: k.ease ?? 'inOut' });
    }
    const hold = def.hold === undefined ? 0.6 : def.hold;
    if (hold !== null) {
      const tEnd = S + lastAt + hold;
      pose.push({ t: tEnd, v: last, ease: 'linear' }, { t: tEnd + (def.release ?? 0.45), v: rest, ease: 'inOut' });
    }

    sample(root, S, tmpR);
    root = root.filter((k) => k.t < S);
    const cur = tmpR.slice();
    root.push({ t: S, v: cur.slice(), ease: 'linear' });
    for (const m of def.root ?? []) {
      root.push({ t: S + m.at, v: cur.slice(), ease: 'linear' });
      cur[0]! += m.move[0]; cur[1]! += m.move[1]; cur[2]! += m.move[2];
      root.push({ t: S + m.at + (m.dur ?? 0.3), v: cur.slice(), ease: m.ease ?? 'inOut' });
    }
  }
  return { pose, root };
}

/** PRNG kecil & deterministik (mulberry32) dari string. */
export function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ActorMotionOptions {
  fps: number;
  durationSec: number;
  /** Pose mentah tanpa spring & lapisan idle (pembanding di lab). */
  raw?: boolean;
  look: LookResolver;
}

export class ActorMotion {
  private readonly pose: Key[];
  private readonly root: Key[];
  private readonly blinks: number[];
  private readonly phase: number[];
  private readonly omega = new Float64Array(NCH);
  private readonly zeta = new Float64Array(NCH);
  private readonly x = new Float64Array(NCH);
  private readonly v = new Float64Array(NCH);
  private readonly target = new Float64Array(NCH);
  private readonly tmpPose = new Float64Array(CH);
  private readonly tmpRoot = new Float64Array(3);
  private n = -1;

  constructor(private readonly actor: CompiledActor, private readonly opts: ActorMotionOptions) {
    const tracks = buildTracks(actor.gestures);
    this.pose = tracks.pose;
    this.root = tracks.root;
    const rnd = seeded(actor.character);
    this.phase = Array.from({ length: 8 }, () => rnd() * Math.PI * 2);
    this.blinks = [];
    for (let t = 0.6 + rnd() * 1.5; t < opts.durationSec + 1; t += 2.2 + rnd() * 2.6) this.blinks.push(t);
    JOINTS.forEach((j, i) => {
      const [f, z] = SPRING[j];
      for (let c = 0; c < 3; c++) { this.omega[i * 3 + c] = 2 * Math.PI * f; this.zeta[i * 3 + c] = z; }
    });
    for (let c = 0; c < 3; c++) { this.omega[ROOT + c] = 2 * Math.PI * ROOT_SPRING[0]; this.zeta[ROOT + c] = ROOT_SPRING[1]; }
  }

  /** Bukaan mulut rata-rata di sekitar t (0..1) — untuk anggukan kecil saat bicara. */
  private talk(t: number): number {
    const fps = this.opts.fps;
    for (const s of this.actor.speech) {
      if (t < s.start || t >= s.end) continue;
      const f = Math.floor((t - s.start) * fps);
      let open = 0, n = 0;
      for (let k = f - 3; k <= f + 3; k++) { if (k >= 0 && k < s.visemes.length) { n++; if (s.visemes[k] !== '-') open++; } }
      return n ? open / n : 0;
    }
    return 0;
  }

  private lookTarget(t: number): string {
    let target = this.actor.facing ?? 'kamera';
    for (const l of this.actor.look) { if (l.start <= t) target = l.target; else break; }
    return target;
  }

  private computeTarget(t: number): void {
    sample(this.pose, t, this.tmpPose);
    sample(this.root, t, this.tmpRoot);
    this.target.set(this.tmpPose, 0);
    this.target.set(this.tmpRoot, ROOT);
    if (this.opts.raw) return;
    const [yaw, pitch] = this.opts.look(this.lookTarget(t), t);
    // Badan & kepala hanya menoleh sebagian (sisanya oleh mata) agar wajah tetap menghadap kamera — "cheat" kartun.
    const cy = Math.max(-1.1, Math.min(1.1, yaw)) * LOOK_BODY, cp = Math.max(-0.5, Math.min(0.5, pitch));
    this.target[J.head * 3 + 1]! += cy * 0.55;
    this.target[J.neck * 3 + 1]! += cy * 0.3;
    this.target[J.chest * 3 + 1]! += cy * 0.15;
    this.target[J.head * 3]! += cp * 0.6;
    this.target[J.neck * 3]! += cp * 0.4;
    // Anggukan kecil mengikuti ritme bicara.
    this.target[J.head * 3]! += (this.talk(t) - 0.5) * 0.08;
  }

  private reset(): void {
    this.computeTarget(0);
    this.x.set(this.target);
    this.v.fill(0);
    this.n = 0;
  }

  private step(): void {
    this.n++;
    this.computeTarget(this.n * DT);
    for (let c = 0; c < NCH; c++) {
      const w = this.omega[c]!, z = this.zeta[c]!;
      const a = w * w * (this.target[c]! - this.x[c]!) - 2 * z * w * this.v[c]!;
      this.v[c]! += a * DT;
      this.x[c]! += this.v[c]! * DT;
    }
  }

  private blinkAt(t: number): number {
    for (const b of this.blinks) {
      if (t < b) break;
      const d = t - b;
      if (d < 0.06) return d / 0.06;
      if (d < 0.17) return 1 - (d - 0.06) / 0.11;
    }
    return 0;
  }

  private mouthAt(t: number): Viseme {
    const fps = this.opts.fps;
    for (const s of this.actor.speech) {
      if (t < s.start || t >= s.end) continue;
      return (s.visemes[Math.floor((t - s.start) * fps)] ?? '-') as Viseme;
    }
    return '-';
  }

  private expressionAt(t: number): Expression {
    let e: Expression = 'netral';
    for (const x of this.actor.expressions) { if (x.at <= t) e = x.expression; else break; }
    return e;
  }

  /** Keadaan tokoh pada t detik sejak awal scene. */
  evaluate(tSec: number): ActorFrame {
    const n = Math.max(0, Math.round(tSec * SOLVER_HZ));
    const t = n * DT;
    const raw = !!this.opts.raw;
    let speed = 0;
    if (raw) {
      this.computeTarget(t);
      this.x.set(this.target);
    } else {
      if (this.n < 0 || n < this.n) this.reset();
      while (this.n < n) this.step();
      for (const j of ['spine', 'chest', 'upperArmL', 'upperArmR'] as const) {
        const i = J[j] * 3;
        speed += Math.abs(this.v[i]!) + Math.abs(this.v[i + 2]!);
      }
    }
    const joints = {} as ActorFrame['joints'];
    JOINTS.forEach((j, i) => { joints[j] = [this.x[i * 3]!, this.x[i * 3 + 1]!, this.x[i * 3 + 2]!]; });
    const root: [number, number, number] = [this.x[ROOT]!, this.x[ROOT + 1]!, this.x[ROOT + 2]!];
    let stretch = 1;
    if (!raw) {
      const ph = this.phase;
      const breath = Math.sin(2 * Math.PI * 0.26 * t + ph[0]!);
      joints.chest[0] += breath * 0.022;
      joints.shoulderL[2] += breath * 0.02;
      joints.shoulderR[2] -= breath * 0.02;
      joints.hips[2] += Math.sin(2 * Math.PI * 0.17 * t + ph[1]!) * 0.02;
      joints.spine[2] -= Math.sin(2 * Math.PI * 0.17 * t + ph[1]!) * 0.015;
      joints.hips[1] += Math.sin(2 * Math.PI * 0.11 * t + ph[2]!) * 0.025;
      joints.head[0] += (Math.sin(1.3 * t + ph[3]!) + Math.sin(2.1 * t + ph[4]!)) * 0.012;
      joints.head[1] += (Math.sin(0.9 * t + ph[5]!) + Math.sin(1.7 * t + ph[6]!)) * 0.015;
      joints.upperArmL[2] += breath * 0.015;
      joints.upperArmR[2] -= breath * 0.015;
      stretch = 1 + 0.035 * Math.tanh(speed / 8) + breath * 0.006;
    }
    const [yaw, pitch] = raw ? [0, 0] : this.opts.look(this.lookTarget(t), t);
    const headYaw = joints.head[1] + joints.neck[1] + joints.chest[1];
    const headPitch = joints.head[0] + joints.neck[0];
    const gaze: [number, number] = [
      Math.max(-1, Math.min(1, (yaw - headYaw) / 0.6)),
      Math.max(-1, Math.min(1, (pitch - headPitch) / 0.4)),
    ];
    return { joints, root, stretch, expression: this.expressionAt(t), mouth: this.mouthAt(t), blink: raw ? 0 : this.blinkAt(t), gaze };
  }
}
