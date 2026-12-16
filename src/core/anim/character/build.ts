// Generator karakter dari kode (overview §4.1): 19 sendi bernama (16 sendi utama + 3 bahu/kaki), badan dari primitif.
// Hierarki Group = kerangka, jadi tidak ada rigging. Pose istirahat: berdiri, lengan turun, semua rotasi 0.
import { Group, type Object3D } from 'three';
import { box, capsule, cylinder, sphere, sphereCap, torus } from '../shapes';
import type { StyleKit } from '../style';
import type { CharacterSpec, JointName } from '../types';
import { JOINTS } from '../types';
import { FaceRig, facePoint } from './face';
import type { ActorFrame } from '../motion/solver';

/** Tinggi tokoh (meter, sebelum skala `body.height`): kira-kira 2,6 kepala — gaya mainan. */
export const BASE_HEIGHT = 1.06;
export const HEAD_RADIUS = 0.165;
/** Tinggi pusat kepala & dada relatif tinggi tokoh — untuk kamera & arah pandang. */
export const HEAD_CENTER_Y = 0.835;
export const CHEST_Y = 0.55;

export interface CharacterRig {
  spec: CharacterSpec;
  /** Di lantai; posisi & arah hadap diatur panggung. */
  root: Group;
  /** Skala squash & stretch. */
  body: Group;
  joints: Record<JointName, Group>;
  face: FaceRig;
  /** Tinggi sebenarnya (meter). */
  height: number;
  apply(frame: ActorFrame): void;
  dispose(): void;
}

const BUILD = { kurus: 0.86, sedang: 1, gemuk: 1.28 } as const;

export function createCharacter(spec: CharacterSpec, s: StyleKit): CharacterRig {
  const root = new Group();
  root.name = spec.id;
  const body = new Group();
  root.add(body);
  const scale = Math.max(0.8, Math.min(1.25, spec.body.height));
  body.scale.setScalar(scale);
  const w = BUILD[spec.body.build];
  const skin = spec.body.skin;
  const top = spec.outfit.topColor;
  const bottom = spec.outfit.bottomColor;
  const shirt = spec.outfit.shirtColor ?? '#f4f1ea';
  const sleeveLong = spec.outfit.top !== 'kemeja';

  const j = {} as Record<JointName, Group>;
  const joint = (name: JointName, parent: Object3D, x: number, y: number, z: number) => {
    const g = new Group();
    g.name = name;
    g.position.set(x, y, z);
    parent.add(g);
    j[name] = g;
    return g;
  };

  // --- tulang
  const hips = joint('hips', body, 0, 0.36, 0);
  const spine = joint('spine', hips, 0, 0.05, 0);
  const chest = joint('chest', spine, 0, 0.1, 0);
  const neck = joint('neck', chest, 0, 0.2, 0);
  const head = joint('head', neck, 0, 0.035, 0);
  for (const side of [1, -1] as const) {
    const L = side === 1 ? 'L' : 'R';
    const sh = joint(`shoulder${L}`, chest, side * 0.06, 0.155, 0);
    const ua = joint(`upperArm${L}`, sh, side * 0.085 * w, 0, 0);
    const la = joint(`lowerArm${L}`, ua, 0, -0.14, 0);
    joint(`hand${L}`, la, 0, -0.13, 0);
    const ul = joint(`upperLeg${L}`, hips, side * 0.068 * w, -0.02, 0);
    const ll = joint(`lowerLeg${L}`, ul, 0, -0.16, 0);
    joint(`foot${L}`, ll, 0, -0.15, 0);
    void ua; void la;
  }

  // --- badan
  const torsoR = 0.118;
  const hipsMesh = s.add(hips, capsule(s, 0.108, 0.03), bottom);
  hipsMesh.scale.set(w, 1, w * 0.92);
  hipsMesh.position.y = 0.02;
  const belly = s.add(spine, capsule(s, torsoR * 0.95, 0.05), top);
  belly.scale.set(w * 1.02, 1, w * 0.95);
  belly.position.y = 0.05;
  const torso = s.add(chest, capsule(s, torsoR, 0.1), top);
  torso.scale.set(w, 1, w * 0.9);
  torso.position.y = 0.075;
  // kerah / bagian depan kemeja
  const collar = s.add(chest, box(s, 0.06, 0.05, 0.02, 0.3), shirt, { outlineScale: 0.6 });
  collar.position.set(0, 0.17, torsoR * w * 0.9 - 0.008);
  collar.rotation.x = -0.25;
  if (spec.outfit.top === 'jas' || spec.outfit.top === 'blazer') {
    for (const side of [1, -1]) {
      const lapel = s.add(chest, box(s, 0.03, 0.11, 0.012, 0.3), top, { outlineScale: 0.6 });
      lapel.position.set(side * 0.04, 0.12, torsoR * w * 0.9 + 0.006);
      lapel.rotation.set(-0.15, 0, side * 0.35);
    }
  }
  s.add(neck, cylinder(s, 0.036, 0.04, 0.06), skin, { outline: false }).position.y = 0.0;

  // --- kepala
  const headMesh = s.add(head, sphere(s, HEAD_RADIUS), skin);
  headMesh.position.y = 0.14;
  headMesh.scale.set(1.02, 0.97, 1);
  for (const side of [1, -1]) {
    const ear = s.add(head, sphere(s, 0.032), skin, { outlineScale: 0.7 });
    ear.position.set(side * HEAD_RADIUS * 1.0, 0.13, 0);
    ear.scale.set(0.6, 1, 0.8);
  }
  const nose = s.add(head, sphere(s, 0.018), skin, { outlineScale: 0.5 });
  const np = facePoint(0.5, 0.6, HEAD_RADIUS * 0.985);
  nose.position.set(np.x, np.y + 0.14, np.z);
  const face = new FaceRig(HEAD_RADIUS, skin, spec.head.facialHair ?? 'tidak_ada', s.gradient);
  face.mesh.position.y = 0.14;
  face.mesh.scale.set(1.02, 0.97, 1);
  head.add(face.mesh);
  buildHair(spec, s, head);
  for (const acc of spec.accessories ?? []) buildAccessory(acc, s, head, chest, w, torsoR);

  // --- lengan
  for (const side of [1, -1] as const) {
    const L = side === 1 ? 'L' : 'R';
    const upper = s.add(j[`upperArm${L}`], capsule(s, 0.04, 0.1), sleeveLong ? top : shirt);
    upper.position.y = -0.065;
    const lower = s.add(j[`lowerArm${L}`], capsule(s, 0.036, 0.09), sleeveLong ? top : skin);
    lower.position.y = -0.06;
    if (sleeveLong) {
      const cuff = s.add(j[`lowerArm${L}`], cylinder(s, 0.034, 0.034, 0.02), shirt, { outlineScale: 0.6 });
      cuff.position.y = -0.12;
    }
    const hand = s.add(j[`hand${L}`], sphere(s, 0.045), skin);
    hand.position.y = -0.02;
    hand.scale.set(0.9, 1.05, 0.75);
    const thumb = s.add(j[`hand${L}`], sphere(s, 0.017), skin, { outlineScale: 0.5 });
    thumb.position.set(-side * 0.01, -0.005, 0.035);

    const thigh = s.add(j[`upperLeg${L}`], capsule(s, 0.052 * Math.sqrt(w), 0.08), bottom);
    thigh.position.y = -0.075;
    const shin = s.add(j[`lowerLeg${L}`], capsule(s, 0.045, 0.085), bottom);
    shin.position.y = -0.07;
    const shoe = s.add(j[`foot${L}`], box(s, 0.085, 0.05, 0.14, 0.4), spec.outfit.shoeColor);
    shoe.position.set(0, -0.012, 0.025);
  }

  for (const name of JOINTS) j[name].rotation.order = 'XYZ';

  return {
    spec, root, body, joints: j, face, height: BASE_HEIGHT * scale,
    apply(f: ActorFrame) {
      for (const name of JOINTS) { const r = f.joints[name]; j[name].rotation.set(r[0], r[1], r[2]); }
      const st = f.stretch;
      body.scale.set(scale / Math.sqrt(st), scale * st, scale / Math.sqrt(st));
      face.update(f);
    },
    dispose() {
      face.dispose();
      root.traverse((o) => { const g = (o as { geometry?: { dispose(): void } }).geometry; g?.dispose(); });
    },
  };
}

function buildHair(spec: CharacterSpec, s: StyleKit, head: Group): void {
  const c = spec.head.hairColor;
  const hy = 0.14;
  switch (spec.head.hair) {
    case 'pendek': {
      // Tudung dimiringkan ke belakang: tepi depan di atas alis, tepi belakang di bawah garis tengah kepala.
      const cap = s.add(head, sphereCap(s, HEAD_RADIUS * 1.05, 1.3), c);
      cap.position.set(0, hy, 0);
      cap.rotation.x = -0.5;
      break;
    }
    case 'bob': {
      const cap = s.add(head, sphereCap(s, HEAD_RADIUS * 1.09, 1.62), c);
      cap.position.set(0, hy, -0.004);
      cap.rotation.x = -0.66;
      for (const side of [1, -1]) {
        const lock = s.add(head, capsule(s, 0.05, 0.11), c);
        lock.position.set(side * HEAD_RADIUS * 0.97, hy - 0.06, -0.01);
      }
      break;
    }
    case 'botak_samping': {
      const geo = torus(s, HEAD_RADIUS * 0.95, 0.026, Math.PI * 1.1);
      geo.rotateZ(Math.PI * 0.95);
      geo.rotateX(Math.PI / 2);
      s.add(head, geo, c).position.set(0, hy - 0.035, -0.01);
      break;
    }
  }
}

function buildAccessory(acc: string, s: StyleKit, head: Group, chest: Group, w: number, torsoR: number): void {
  const hy = 0.14;
  switch (acc) {
    case 'peci': {
      const peci = s.add(head, cylinder(s, HEAD_RADIUS * 0.84, HEAD_RADIUS * 0.9, 0.085), '#1d1b20');
      peci.position.set(0, hy + HEAD_RADIUS * 0.8, -0.012);
      peci.rotation.x = -0.12;
      break;
    }
    case 'kacamata': {
      for (const side of [-1, 1]) {
        const p = facePoint(0.5 + side * 0.145, 0.44, HEAD_RADIUS * 1.07);
        const ring = s.add(head, torus(s, 0.043, 0.006), '#2a2a2e', { outline: false, castShadow: false });
        ring.position.set(p.x, p.y + hy, p.z);
        ring.rotation.y = Math.atan2(p.x, p.z);
      }
      const bridge = s.add(head, box(s, 0.04, 0.008, 0.008, 0.2), '#2a2a2e', { outline: false, castShadow: false });
      const b = facePoint(0.5, 0.42, HEAD_RADIUS * 1.08);
      bridge.position.set(b.x, b.y + hy, b.z);
      break;
    }
    case 'dasi': {
      const knot = s.add(chest, box(s, 0.03, 0.025, 0.015, 0.3), '#a3202a', { outlineScale: 0.5 });
      knot.position.set(0, 0.17, torsoR * w * 0.9 + 0.004);
      const tie = s.add(chest, box(s, 0.032, 0.12, 0.012, 0.3), '#a3202a', { outlineScale: 0.5 });
      tie.position.set(0, 0.1, torsoR * w * 0.9 + 0.01);
      break;
    }
    case 'id_card': {
      const card = s.add(chest, box(s, 0.045, 0.06, 0.006, 0.2), '#ffffff', { outlineScale: 0.5 });
      card.position.set(-0.05, 0.06, torsoR * w * 0.9 + 0.012);
      const stripe = s.add(chest, box(s, 0.046, 0.014, 0.007, 0.1), '#006666', { outline: false });
      stripe.position.set(-0.05, 0.08, torsoR * w * 0.9 + 0.013);
      break;
    }
  }
}
