// Lokasi contoh F0: ruang kerja pejabat malam hari, dibangun dari primitif (overview §4.3).
import { AmbientLight, DirectionalLight, Group, HemisphereLight, PointLight, Vector3 } from 'three';
import { box, cylinder, sphere } from '../shapes';
import type { StyleKit } from '../style';

export interface Environment {
  id: string;
  group: Group;
  spawns: Record<string, Vector3>;
  /** Pusat & tinggi bidang pandang untuk kamera `wide`. */
  wide: { center: Vector3; viewHeight: number };
  background: string;
  dispose(): void;
}

export const ENVIRONMENT_IDS = ['env_kantor_malam'] as const;

export function createEnvironment(id: string, s: StyleKit): Environment {
  if (id !== 'env_kantor_malam') throw new Error(`Lokasi "${id}" tidak ada di kit`);
  return officeNight(s);
}

function officeNight(s: StyleKit): Environment {
  const g = new Group();
  g.name = 'env_kantor_malam';
  const add = (geo: Parameters<StyleKit['add']>[1], color: string, x: number, y: number, z: number, opts: Parameters<StyleKit['add']>[3] = {}) => {
    const m = s.add(g, geo, color, opts);
    m.position.set(x, y, z);
    return m;
  };

  // Lantai & dinding
  add(box(s, 5.4, 0.1, 4.6, 0.05), '#8a5a3c', 0, -0.05, -0.1, { outline: false, castShadow: false });
  add(box(s, 3.2, 0.012, 2.2, 0.02), '#7c2430', -0.1, 0.006, -0.55, { outline: false, castShadow: false }); // karpet
  add(box(s, 5.4, 2.8, 0.12, 0.02), '#d9c7a5', 0, 1.4, -2.2, { outline: false, castShadow: false });
  add(box(s, 5.4, 0.7, 0.14, 0.05), '#6e4a33', 0, 0.35, -2.16, { outline: false });
  add(box(s, 0.12, 2.8, 4.6, 0.02), '#cdb994', -2.7, 1.4, -0.1, { outline: false, castShadow: false });
  add(box(s, 0.14, 0.7, 4.6, 0.05), '#6e4a33', -2.66, 0.35, -0.1, { outline: false });

  // Jendela malam
  add(box(s, 1.3, 1.05, 0.08, 0.1), '#5b3d2a', 1.05, 1.5, -2.13);
  add(box(s, 1.14, 0.89, 0.02), '#18264a', 1.05, 1.5, -2.08, { outline: false, castShadow: false, emissive: '#18264a', emissiveIntensity: 0.9 });
  for (const [x, y, h] of [[0.7, 1.2, 0.3], [0.86, 1.17, 0.24], [1.02, 1.22, 0.4], [1.2, 1.16, 0.22], [1.36, 1.19, 0.32]] as const) {
    add(box(s, 0.13, h, 0.01, 0.05), '#0e1630', x, y + h / 2 - 0.12, -2.066, { outline: false, castShadow: false });
    for (let k = 0; k < 3; k++) add(box(s, 0.02, 0.02, 0.005, 0.1), '#ffd479', x - 0.03 + (k % 2) * 0.05, y + 0.02 + k * 0.06, -2.06, { outline: false, castShadow: false, emissive: '#ffd479', emissiveIntensity: 1 });
  }
  add(box(s, 0.05, 0.89, 0.04), '#5b3d2a', 1.05, 1.5, -2.07);
  add(box(s, 1.14, 0.05, 0.04), '#5b3d2a', 1.05, 1.5, -2.07);

  // Bingkai foto di dinding
  add(box(s, 0.5, 0.62, 0.05, 0.1), '#b08d3a', -0.35, 1.72, -2.13);
  add(box(s, 0.4, 0.52, 0.02), '#e9e2cf', -0.35, 1.72, -2.1, { outline: false, castShadow: false });
  add(sphere(s, 0.09), '#7a5a48', -0.35, 1.78, -2.09, { outline: false, castShadow: false });

  // Bendera merah putih
  add(cylinder(s, 0.018, 0.022, 1.9), '#c9c2b4', -1.35, 0.95, -1.75);
  add(sphere(s, 0.035), '#d4af37', -1.35, 1.92, -1.75);
  add(box(s, 0.52, 0.17, 0.015, 0.1), '#d22630', -1.08, 1.7, -1.75, { outlineScale: 0.6 });
  add(box(s, 0.52, 0.17, 0.015, 0.1), '#f5f3ee', -1.08, 1.53, -1.75, { outlineScale: 0.6 });
  add(cylinder(s, 0.12, 0.15, 0.06), '#3a3a3a', -1.35, 0.03, -1.75);

  // Rak buku
  add(box(s, 0.9, 1.5, 0.34, 0.05), '#5b3d2a', -2.1, 0.75, -1.9);
  const books = ['#a3202a', '#1f3a5f', '#d4a537', '#2f6b4f', '#6d3b6e', '#c4622d'];
  for (let shelf = 0; shelf < 3; shelf++) {
    add(box(s, 0.82, 0.03, 0.3), '#4a3122', -2.1, 0.32 + shelf * 0.42, -1.86, { outline: false });
    for (let b = 0; b < 6; b++) {
      const h = 0.22 + ((b * 7 + shelf * 3) % 5) * 0.025;
      add(box(s, 0.09, h, 0.22, 0.15), books[(b + shelf * 2) % books.length]!, -2.43 + b * 0.115, 0.335 + shelf * 0.42 + h / 2, -1.84, { outlineScale: 0.5 });
    }
  }

  // Tanaman pot
  add(cylinder(s, 0.15, 0.11, 0.3), '#c86f3e', 1.95, 0.15, -1.7);
  add(sphere(s, 0.24), '#3f8a4a', 1.95, 0.48, -1.7);
  add(sphere(s, 0.17), '#4fa35b', 1.85, 0.66, -1.62);
  add(sphere(s, 0.15), '#367a40', 2.07, 0.62, -1.78);

  // Kursi direktur (di belakang meja)
  add(box(s, 0.5, 0.08, 0.46, 0.3), '#2b2023', -0.35, 0.42, -1.48);
  add(box(s, 0.5, 0.72, 0.1, 0.3), '#2b2023', -0.35, 0.84, -1.72);
  add(cylinder(s, 0.03, 0.03, 0.3), '#6a6a6a', -0.35, 0.24, -1.48);
  add(cylinder(s, 0.22, 0.22, 0.04), '#3a3a3a', -0.35, 0.04, -1.48);

  // Meja kerja
  add(box(s, 1.45, 0.07, 0.66, 0.12), '#5e3a22', -0.35, 0.5, -0.82);
  add(box(s, 1.4, 0.44, 0.06, 0.1), '#4d2f1c', -0.35, 0.24, -0.52);
  for (const sx of [-1, 1]) add(box(s, 0.06, 0.46, 0.6, 0.1), '#4d2f1c', -0.35 + sx * 0.67, 0.23, -0.82);
  add(box(s, 0.5, 0.06, 0.012, 0.2), '#d4af37', -0.35, 0.36, -0.488, { outlineScale: 0.5 }); // plakat
  // Barang di meja
  add(box(s, 0.22, 0.012, 0.3, 0.05), '#fbfaf6', -0.12, 0.54, -0.78, { outlineScale: 0.4 });
  add(box(s, 0.2, 0.012, 0.28, 0.05), '#f1efe8', -0.1, 0.552, -0.76, { outlineScale: 0.4 });
  add(cylinder(s, 0.04, 0.035, 0.1), '#1f3a5f', -0.88, 0.59, -0.98);
  add(cylinder(s, 0.07, 0.08, 0.025), '#2f6b4f', -0.66, 0.548, -1.0);
  add(cylinder(s, 0.012, 0.012, 0.22), '#d4af37', -0.66, 0.66, -1.0);
  const shade = add(cylinder(s, 0.05, 0.11, 0.08), '#2f8a5a', -0.62, 0.78, -0.98, { emissive: '#2f8a5a', emissiveIntensity: 0.25 });
  shade.rotation.z = -0.3;
  add(sphere(s, 0.03), '#fff1c4', -0.6, 0.74, -0.97, { outline: false, castShadow: false, emissive: '#ffe08a', emissiveIntensity: 1.5 });

  // Cahaya: hangat dari lampu meja + kunci dari depan-kanan + isi biru malam dari jendela.
  const hemi = new HemisphereLight('#f6e7cf', '#4a3324', 0.95);
  const key = new DirectionalLight('#fff1dc', 1.7);
  key.position.set(1.6, 3.2, 2.4);
  key.target.position.set(-0.1, 0.4, -0.8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -2.6; key.shadow.camera.right = 2.6; key.shadow.camera.top = 2.6; key.shadow.camera.bottom = -1;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 9;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.02;
  const lamp = new PointLight('#ffcf7a', 0.06, 1.4, 2);
  lamp.position.set(-0.62, 0.8, -0.95);
  const moon = new DirectionalLight('#7f9cff', 0.5);
  moon.position.set(1.0, 1.6, -3);
  g.add(hemi, key, key.target, lamp, moon, new AmbientLight('#ffffff', 0.15));

  return {
    id: 'env_kantor_malam',
    group: g,
    spawns: {
      belakang_meja: new Vector3(-0.35, 0, -1.12),
      samping_meja: new Vector3(0.6, 0, -0.98),
      depan_meja: new Vector3(0.45, 0, -0.1),
      tengah: new Vector3(0.1, 0, 0.2),
      dekat_jendela: new Vector3(1.1, 0, -1.4),
    },
    wide: { center: new Vector3(0.05, 0.62, -0.75), viewHeight: 2.0 },
    background: '#1a1416',
    dispose() { g.traverse((o) => { (o as { geometry?: { dispose(): void } }).geometry?.dispose(); }); },
  };
}
