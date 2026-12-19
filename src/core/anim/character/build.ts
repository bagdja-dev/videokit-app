// Generator karakter dari kode (overview §4.1): 19 sendi bernama (16 sendi utama + 3 bahu/kaki), badan dari primitif.
// Hierarki Group = kerangka, jadi tidak ada rigging. Pose istirahat: berdiri, lengan turun, semua rotasi 0.
import { Group, type Object3D, Vector3 } from 'three';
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
/** Tinggi sendi pangkal paha dari lantai saat berdiri (sebelum skala) — untuk posisi duduk. */
export const HIP_PIVOT_Y = 0.34;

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
  /** Skala tubuh (body.height terbatas 0,8–1,25). */
  scale: number;
  /** Titik genggam barang di tiap tangan. */
  sockets: { R: Group; L: Group };
  apply(frame: ActorFrame): void;
  dispose(): void;
}

const Y_AXIS = new Vector3(0, 1, 0);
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
  const topKind = spec.outfit.top;
  const sleeveLong = topKind === 'jas' || topKind === 'blazer' || topKind === 'batik' || topKind === 'seragam';
  const bottomKind = spec.outfit.bottom ?? 'celana';
  const shoeKind = spec.outfit.shoes ?? 'pantofel';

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
  buildTop(spec, s, chest, w, torsoR, shirt);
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
  for (const acc of spec.accessories ?? []) buildAccessory(acc, s, j, w, torsoR);

  // --- lengan
  const sockets = {} as { R: Group; L: Group };
  for (const side of [1, -1] as const) {
    const L = side === 1 ? 'L' : 'R';
    const upper = s.add(j[`upperArm${L}`], capsule(s, 0.04, 0.1), sleeveLong ? top : topKind === 'kaos' ? top : shirt);
    upper.position.y = -0.065;
    if (!sleeveLong) {
      // lengan pendek: lengan baju di pangkal, kulit di bawahnya
      upper.scale.set(1.08, 0.55, 1.08);
      upper.position.y = -0.035;
      s.add(j[`upperArm${L}`], capsule(s, 0.034, 0.08), skin).position.y = -0.085;
    }
    const lower = s.add(j[`lowerArm${L}`], capsule(s, 0.036, 0.09), sleeveLong ? top : skin);
    lower.position.y = -0.06;
    if (sleeveLong) {
      const cuff = s.add(j[`lowerArm${L}`], cylinder(s, 0.034, 0.034, 0.02), topKind === 'batik' ? top : shirt, { outlineScale: 0.6 });
      cuff.position.y = -0.12;
    }
    const hand = s.add(j[`hand${L}`], sphere(s, 0.045), skin);
    hand.position.y = -0.02;
    hand.scale.set(0.9, 1.05, 0.75);
    const thumb = s.add(j[`hand${L}`], sphere(s, 0.017), skin, { outlineScale: 0.5 });
    thumb.position.set(-side * 0.01, -0.005, 0.035);
    const socket = new Group();
    socket.name = `item${L}`;
    socket.position.set(0, -0.045, 0.03);
    j[`hand${L}`].add(socket);
    sockets[L] = socket;

    const shortLegs = bottomKind === 'celana_pendek' || bottomKind === 'rok';
    const thigh = s.add(j[`upperLeg${L}`], capsule(s, 0.052 * Math.sqrt(w), 0.08), bottomKind === 'rok' ? skin : bottom);
    thigh.position.y = -0.075;
    const shin = s.add(j[`lowerLeg${L}`], capsule(s, 0.045, 0.085), shortLegs ? skin : bottom);
    shin.position.y = -0.07;
    buildShoe(shoeKind, spec.outfit.shoeColor, skin, s, j[`foot${L}`]);
  }
  buildBottom(bottomKind, bottom, s, hips, w);

  for (const name of JOINTS) j[name].rotation.order = 'XYZ';

  return {
    spec, root, body, joints: j, face, height: BASE_HEIGHT * scale, scale, sockets,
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

function buildTop(spec: CharacterSpec, s: StyleKit, chest: Group, w: number, torsoR: number, shirt: string): void {
  const kind = spec.outfit.top;
  const top = spec.outfit.topColor;
  const front = torsoR * w * 0.9;
  if (kind !== 'kaos') {
    // kerah kemeja / bagian depan
    const collar = s.add(chest, box(s, 0.06, 0.05, 0.02, 0.3), kind === 'batik' || kind === 'seragam' || kind === 'kemeja' ? top : shirt, { outlineScale: 0.6 });
    collar.position.set(0, 0.17, front - 0.008);
    collar.rotation.x = -0.25;
    for (const side of [1, -1]) {
      const wing = s.add(chest, box(s, 0.04, 0.018, 0.03, 0.3), kind === 'jas' || kind === 'blazer' ? shirt : top, { outlineScale: 0.5 });
      wing.position.set(side * 0.03, 0.2, front - 0.02);
      wing.rotation.set(-0.3, 0, side * -0.5);
    }
  } else {
    const neckline = s.add(chest, torus(s, 0.042, 0.008), '#ffffff', { outline: false });
    neckline.position.set(0, 0.19, 0.01);
    neckline.rotation.x = Math.PI / 2 - 0.25;
  }
  if (kind === 'jas' || kind === 'blazer') {
    for (const side of [1, -1]) {
      const lapel = s.add(chest, box(s, 0.03, 0.11, 0.012, 0.3), top, { outlineScale: 0.6 });
      lapel.position.set(side * 0.04, 0.12, front + 0.006);
      lapel.rotation.set(-0.15, 0, side * 0.35);
    }
  }
  if (kind === 'kemeja' || kind === 'seragam' || kind === 'batik') {
    for (let k = 0; k < 3; k++) {
      const btn = s.add(chest, sphere(s, 0.006), kind === 'batik' ? '#3a2416' : '#e9e6dd', { outline: false, castShadow: false });
      btn.position.set(0, 0.13 - k * 0.045, front + 0.004);
    }
  }
  if (kind === 'seragam') {
    for (const side of [1, -1]) {
      const pocket = s.add(chest, box(s, 0.045, 0.04, 0.008, 0.3), top, { outlineScale: 0.5 });
      pocket.position.set(side * 0.055, 0.1, front + 0.002);
      const ep = s.add(chest, box(s, 0.05, 0.012, 0.03, 0.3), '#2b2b2b', { outlineScale: 0.4 });
      ep.position.set(side * 0.1 * w, 0.185, 0);
    }
  }
  if (kind === 'batik') {
    // motif kawung sederhana: bintik gelap & terang di depan & belakang badan
    const dark = '#3a2416', gold = '#d4a537';
    for (let k = 0; k < 10; k++) {
      const row = Math.floor(k / 5), col = k % 5;
      const ang = -0.9 + col * 0.45;
      for (const back of [0, Math.PI]) {
        const dot = s.add(chest, sphere(s, 0.013), k % 2 ? gold : dark, { outline: false, castShadow: false });
        dot.position.set(Math.sin(ang + back) * torsoR * w * 1.0, 0.05 + row * 0.07, Math.cos(ang + back) * torsoR * w * 0.9);
        dot.scale.set(1, 1, 0.4);
        dot.lookAt(0, dot.position.y, 0);
      }
    }
  }
}

function buildBottom(kind: string, color: string, s: StyleKit, hips: Group, w: number): void {
  if (kind === 'rok' || kind === 'rok_panjang') {
    const long = kind === 'rok_panjang';
    const h = long ? 0.3 : 0.17;
    const skirt = s.add(hips, cylinder(s, 0.1 * w, (long ? 0.15 : 0.14) * w, h), color);
    skirt.position.y = -h / 2 + 0.04;
    skirt.scale.z = 0.9;
  }
  if (kind === 'celana_pendek') {
    for (const side of [1, -1]) {
      const leg = s.add(hips, cylinder(s, 0.06, 0.064, 0.08), color, { outlineScale: 0.7 });
      leg.position.set(side * 0.068 * w, -0.06, 0);
    }
  }
}

function buildShoe(kind: string, color: string, skin: string, s: StyleKit, foot: Group): void {
  if (kind === 'sandal') {
    const sole = s.add(foot, box(s, 0.085, 0.015, 0.14, 0.3), color);
    sole.position.set(0, -0.03, 0.025);
    const toes = s.add(foot, box(s, 0.075, 0.035, 0.11, 0.5), skin);
    toes.position.set(0, -0.005, 0.025);
    const strap = s.add(foot, box(s, 0.088, 0.02, 0.03, 0.3), color, { outlineScale: 0.5 });
    strap.position.set(0, 0.005, 0.05);
    return;
  }
  const shoe = s.add(foot, box(s, 0.085, 0.05, 0.14, 0.4), color);
  shoe.position.set(0, -0.012, 0.025);
  if (kind === 'sepatu_kets') {
    const sole = s.add(foot, box(s, 0.09, 0.018, 0.145, 0.3), '#f4f4f0', { outlineScale: 0.5 });
    sole.position.set(0, -0.032, 0.025);
  }
}

function buildHair(spec: CharacterSpec, s: StyleKit, head: Group): void {
  const c = spec.head.hairColor;
  const hy = 0.14;
  const R = HEAD_RADIUS;
  const cap = (r: number, theta: number, tilt: number, z = 0) => {
    const m = s.add(head, sphereCap(s, R * r, theta), c);
    m.position.set(0, hy, z);
    m.rotation.x = tilt;
    return m;
  };
  switch (spec.head.hair) {
    case 'pendek':
      // Tudung dimiringkan ke belakang: tepi depan di atas alis, tepi belakang di bawah garis tengah kepala.
      cap(1.05, 1.3, -0.5);
      break;
    case 'cepak':
      cap(1.025, 1.15, -0.55);
      break;
    case 'belah_samping': {
      cap(1.06, 1.32, -0.48);
      const swoop = s.add(head, sphere(s, R * 0.55), c);
      swoop.position.set(R * 0.32, hy + R * 0.72, R * 0.3);
      swoop.scale.set(1.25, 0.42, 0.85);
      swoop.rotation.z = -0.35;
      break;
    }
    case 'botak':
      break;
    case 'botak_samping': {
      const geo = torus(s, R * 0.95, 0.026, Math.PI * 1.1);
      geo.rotateZ(Math.PI * 0.95);
      geo.rotateX(Math.PI / 2);
      s.add(head, geo, c).position.set(0, hy - 0.035, -0.01);
      break;
    }
    case 'bob': {
      cap(1.09, 1.62, -0.66, -0.004);
      for (const side of [1, -1]) {
        const lock = s.add(head, capsule(s, 0.05, 0.11), c);
        lock.position.set(side * R * 0.97, hy - 0.06, -0.01);
      }
      break;
    }
    case 'panjang': {
      cap(1.09, 1.62, -0.66, -0.004);
      const back = s.add(head, capsule(s, R * 0.82, 0.16), c);
      back.position.set(0, hy - 0.13, -R * 0.45);
      back.scale.set(1.05, 1, 0.55);
      for (const side of [1, -1]) {
        const lock = s.add(head, capsule(s, 0.048, 0.2), c);
        lock.position.set(side * R * 0.95, hy - 0.11, -0.02);
      }
      break;
    }
    case 'kuncir': {
      cap(1.06, 1.45, -0.6);
      const band = s.add(head, sphere(s, 0.03), '#c0392b', { outlineScale: 0.5 });
      band.position.set(0, hy + R * 0.45, -R * 1.0);
      const tail = s.add(head, capsule(s, 0.05, 0.12), c);
      tail.position.set(0, hy + R * 0.05, -R * 1.15);
      tail.rotation.x = 0.3;
      break;
    }
    case 'jilbab': {
      // Kain menutup kepala, sisi & belakang; bukaan wajah di depan. Warna = hairColor.
      const hood = cap(1.13, 1.95, -1.0, -0.006);
      hood.scale.set(1.04, 1.02, 1.0);
      const wrap = s.add(head, torus(s, R * 0.98, 0.035, Math.PI * 1.25), c);
      wrap.position.set(0, hy - R * 0.1, 0.005);
      wrap.rotation.set(-0.35, 0, Math.PI * 1.375);
      wrap.rotation.order = 'XYZ';
      const drape = s.add(head, cylinder(s, R * 0.7, R * 1.25, 0.2), c);
      drape.position.set(0, hy - R * 1.25, -0.005);
      break;
    }
  }
}

function buildAccessory(acc: string, s: StyleKit, j: Record<JointName, Group>, w: number, torsoR: number): void {
  const hy = 0.14;
  const { head, chest } = j;
  const front = torsoR * w * 0.9;
  switch (acc) {
    case 'peci': {
      const peci = s.add(head, cylinder(s, HEAD_RADIUS * 0.84, HEAD_RADIUS * 0.9, 0.085), '#1d1b20');
      peci.position.set(0, hy + HEAD_RADIUS * 0.8, -0.012);
      peci.rotation.x = -0.12;
      break;
    }
    case 'kacamata': case 'kacamata_hitam': {
      const dark = acc === 'kacamata_hitam';
      for (const side of [-1, 1]) {
        const p = facePoint(0.5 + side * 0.145, 0.44, HEAD_RADIUS * 1.07);
        const ring = s.add(head, torus(s, 0.043, 0.006), '#2a2a2e', { outline: false, castShadow: false });
        ring.position.set(p.x, p.y + hy, p.z);
        ring.rotation.y = Math.atan2(p.x, p.z);
        if (dark) {
          const lens = s.add(head, cylinder(s, 0.045, 0.045, 0.004), '#15151a', { outline: false, castShadow: false });
          lens.position.copy(ring.position);
          lens.rotation.set(Math.PI / 2, 0, 0);
          lens.rotateOnWorldAxis(Y_AXIS, Math.atan2(p.x, p.z));
        }
      }
      const bridge = s.add(head, box(s, 0.04, 0.008, 0.008, 0.2), '#2a2a2e', { outline: false, castShadow: false });
      const b = facePoint(0.5, 0.42, HEAD_RADIUS * 1.08);
      bridge.position.set(b.x, b.y + hy, b.z);
      break;
    }
    case 'dasi': {
      const knot = s.add(chest, box(s, 0.03, 0.025, 0.015, 0.3), '#a3202a', { outlineScale: 0.5 });
      knot.position.set(0, 0.17, front + 0.004);
      const tie = s.add(chest, box(s, 0.032, 0.12, 0.012, 0.3), '#a3202a', { outlineScale: 0.5 });
      tie.position.set(0, 0.1, front + 0.01);
      break;
    }
    case 'id_card': {
      const card = s.add(chest, box(s, 0.045, 0.06, 0.006, 0.2), '#ffffff', { outlineScale: 0.5 });
      card.position.set(-0.05, 0.06, front + 0.012);
      const stripe = s.add(chest, box(s, 0.046, 0.014, 0.007, 0.1), '#006666', { outline: false });
      stripe.position.set(-0.05, 0.08, front + 0.013);
      break;
    }
    case 'jam_tangan': {
      const strap = s.add(j.lowerArmL, torus(s, 0.036, 0.009), '#2a2a2e', { outline: false });
      strap.position.y = -0.11;
      strap.rotation.x = Math.PI / 2;
      const dial = s.add(j.lowerArmL, cylinder(s, 0.017, 0.017, 0.008), '#d4af37', { outlineScale: 0.4 });
      dial.position.set(0, -0.11, 0.04);
      dial.rotation.x = Math.PI / 2;
      break;
    }
    case 'pulpen_saku': {
      const pen = s.add(chest, cylinder(s, 0.005, 0.005, 0.05), '#1f3a5f', { outlineScale: 0.4 });
      pen.position.set(0.055, 0.12, front + 0.006);
      const clip = s.add(chest, box(s, 0.004, 0.02, 0.003), '#d4d4d4', { outline: false });
      clip.position.set(0.055, 0.135, front + 0.012);
      break;
    }
    case 'headset': {
      const band = s.add(head, torus(s, HEAD_RADIUS * 1.07, 0.01, Math.PI), '#2a2a2e', { outlineScale: 0.5 });
      band.position.set(0, hy, -0.01);
      for (const side of [1, -1]) {
        const ear = s.add(head, cylinder(s, 0.04, 0.04, 0.025), '#2a2a2e', { outlineScale: 0.5 });
        ear.position.set(side * HEAD_RADIUS * 1.05, hy, -0.01);
        ear.rotation.z = Math.PI / 2;
      }
      const boom = s.add(head, cylinder(s, 0.005, 0.005, 0.12), '#2a2a2e', { outline: false });
      boom.position.set(HEAD_RADIUS * 0.88, hy - 0.07, 0.07);
      boom.rotation.set(1.1, 0, 0.35);
      const mic = s.add(head, sphere(s, 0.012), '#2a2a2e', { outline: false });
      mic.position.set(HEAD_RADIUS * 0.6, hy - 0.11, 0.13);
      break;
    }
  }
}
