// Lokasi dari data (EnvironmentSpec, overview §4.3): ruangan (lantai + 3 dinding) + props katalog + preset cahaya.
// Lokasi bawaan kit (catalog.ts) dan lokasi kustom/buatan AI memakai jalur yang sama.
import { AmbientLight, DirectionalLight, Group, HemisphereLight, PointLight, Vector3 } from 'three';
import { box } from '../shapes';
import type { StyleKit } from '../style';
import type { EnvironmentSpec } from '../types';
import { propById, spawnsOf } from './catalog';
export { resolveLocation } from './catalog';
import { buildProp } from './props';

export interface Spawn {
  position: Vector3;
  /** Ada bila titik ini kursi: tinggi dudukan & arah hadap kursi (radian). */
  seat?: { height: number; yaw: number };
}

export interface Environment {
  id: string;
  group: Group;
  spawns: Record<string, Spawn>;
  /** Pusat & tinggi bidang pandang untuk kamera `wide` tanpa tokoh, plus batas ruangan untuk kamera. */
  wide: { center: Vector3; viewHeight: number; room: { back: number; halfWidth: number } };
  background: string;
  dispose(): void;
}

const FLAT = { outline: false, castShadow: false } as const;
const WALL_T = 0.12;

export function createEnvironment(spec: EnvironmentSpec, s: StyleKit): Environment {
  const g = new Group();
  g.name = spec.id;
  const { width: W, depth: D } = spec.room;
  const H = spec.room.height ?? 2.8;
  const back = -D / 2 + 0.1; // pusat dinding belakang (z)
  const zc = back + D / 2 - 0.0; // pusat lantai
  const add = (geo: Parameters<StyleKit['add']>[1], color: string, x: number, y: number, z: number, opts: Parameters<StyleKit['add']>[3] = {}) => {
    const m = s.add(g, geo, color, opts);
    m.position.set(x, y, z);
    return m;
  };

  // --- ruangan
  const floorColor = spec.room.floorColor ?? '#8a5a3c';
  add(box(s, W, 0.1, D, 0.05), floorColor, 0, -0.05, zc - 0.1, FLAT);
  const lines = spec.room.floor === 'keramik' ? 0.5 : spec.room.floor === 'kayu' ? 0.22 : 0;
  if (lines > 0) {
    const line = shade(floorColor, -0.12);
    for (let x = -W / 2 + lines; x < W / 2; x += lines) add(box(s, 0.008, 0.002, D, 0), line, x, 0.001, zc - 0.1, FLAT);
    if (spec.room.floor === 'keramik') for (let z = back; z < back + D; z += lines) add(box(s, W, 0.002, 0.008, 0), line, 0, 0.001, z, FLAT);
  }
  if (spec.room.rug) {
    const r = spec.room.rug;
    add(box(s, r.size[0], 0.012, r.size[1], 0.02), r.color, r.at[0], 0.006, r.at[1], FLAT);
  }
  const wall = spec.room.wallColor;
  add(box(s, W, H, WALL_T, 0.02), wall, 0, H / 2, back, FLAT);
  const side = shade(wall, -0.06);
  for (const sx of [-1, 1]) add(box(s, WALL_T, H, D, 0.02), side, sx * (W / 2), H / 2, zc - 0.1, FLAT);
  if (spec.room.trimColor) {
    const t = spec.room.trimColor;
    add(box(s, W, 0.7, WALL_T + 0.02, 0.05), t, 0, 0.35, back + 0.01, { outline: false });
    for (const sx of [-1, 1]) add(box(s, WALL_T + 0.02, 0.7, D, 0.05), t, sx * (W / 2 - 0.01), 0.35, zc - 0.1, { outline: false });
  }

  // --- props
  const wallFront = back + WALL_T / 2;
  for (const p of spec.props) {
    const meta = propById.get(p.prop);
    if (!meta) throw new Error(`Prop "${p.prop}" tidak ada di kit`);
    const obj = buildProp(p.prop, s, p.color);
    const yaw = ((p.rot ?? 0) * Math.PI) / 180;
    let [x, y, z] = p.at.length === 3 ? [p.at[0], p.at[1], p.at[2]] : [p.at[0], 0, p.at[1]];
    if (meta.wall) {
      // Tempel ke dinding sesuai arah hadap: rot 0 = dinding belakang, −90 = kanan, 90 = kiri.
      if (Math.abs(yaw) < 0.1) z = wallFront + 0.04;
      else if (yaw < 0) x = W / 2 - WALL_T / 2 - 0.04;
      else x = -W / 2 + WALL_T / 2 + 0.04;
      if (p.at.length === 2) y = 0;
    }
    obj.position.set(x, y, z);
    obj.rotation.y = yaw;
    if (p.scale) obj.scale.setScalar(p.scale);
    g.add(obj);
  }

  // --- titik muncul
  const spawns: Record<string, Spawn> = {};
  for (const [name, info] of Object.entries(spawnsOf(spec))) {
    spawns[name] = { position: new Vector3(info.x, 0, info.z), seat: info.seat };
  }
  const pts = Object.values(spawns).map((v) => v.position);
  const cx = pts.length ? pts.reduce((a, p) => a + p.x, 0) / pts.length : 0;
  const cz = pts.length ? pts.reduce((a, p) => a + p.z, 0) / pts.length : back + 1.5;

  const bg = addLighting(spec.lighting, g, { W, D, back });

  return {
    id: spec.id,
    group: g,
    spawns,
    wide: { center: new Vector3(cx, 0.62, cz), viewHeight: 2.0, room: { back: wallFront, halfWidth: W / 2 } },
    background: bg,
    dispose() { g.traverse((o) => { (o as { geometry?: { dispose(): void } }).geometry?.dispose(); }); },
  };
}

/** Preset cahaya; kembalikan warna latar (terlihat hanya di luar ruangan). */
function addLighting(preset: string, g: Group, room: { W: number; D: number; back: number }): string {
  const key = (color: string, intensity: number, pos: [number, number, number]) => {
    const k = new DirectionalLight(color, intensity);
    k.position.set(...pos);
    k.target.position.set(0, 0.4, room.back + 1.4);
    k.castShadow = true;
    k.shadow.mapSize.set(1024, 1024);
    const r = Math.max(room.W, room.D) / 2 + 0.3;
    k.shadow.camera.left = -r; k.shadow.camera.right = r; k.shadow.camera.top = r; k.shadow.camera.bottom = -1;
    k.shadow.camera.near = 0.5; k.shadow.camera.far = 10;
    k.shadow.bias = -0.0008;
    k.shadow.normalBias = 0.02;
    g.add(k, k.target);
    return k;
  };
  switch (preset) {
    case 'kantor_malam': {
      g.add(new HemisphereLight('#f6e7cf', '#4a3324', 0.95), new AmbientLight('#ffffff', 0.15));
      key('#fff1dc', 1.7, [1.6, 3.2, 2.4]);
      const lamp = new PointLight('#ffcf7a', 0.06, 1.4, 2);
      lamp.position.set(-0.62, 0.8, -0.95);
      const moon = new DirectionalLight('#7f9cff', 0.5);
      moon.position.set(1.0, 1.6, -3);
      g.add(lamp, moon);
      return '#1a1416';
    }
    case 'ruang_rapat':
      g.add(new HemisphereLight('#ffffff', '#5a5f66', 1.15), new AmbientLight('#ffffff', 0.2));
      key('#fffaf0', 1.5, [-1.4, 3.4, 2.6]);
      return '#20252b';
    case 'pelayanan_siang':
      g.add(new HemisphereLight('#fffdf2', '#7a7468', 1.2), new AmbientLight('#ffffff', 0.22));
      key('#fff4dd', 1.45, [1.8, 3.4, 2.8]);
      return '#2a2a24';
    case 'studio':
      g.add(new HemisphereLight('#ffffff', '#3a4a4a', 1.2), new AmbientLight('#ffffff', 0.2));
      key('#ffffff', 1.4, [1.4, 3.0, 2.6]);
      return '#1e3333';
    case 'kantor_siang':
    default:
      g.add(new HemisphereLight('#fbfbf5', '#6b6658', 1.15), new AmbientLight('#ffffff', 0.2));
      key('#fff6e6', 1.5, [1.5, 3.3, 2.6]);
      return '#222826';
  }
}

/** Gelapkan/terangkan warna hex (k −1..1). */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(Math.max(0, Math.min(255, k < 0 ? c * (1 + k) : c + (255 - c) * k))));
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}
