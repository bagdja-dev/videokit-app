// Builder 3D props kit (katalog: catalog.ts). Setiap prop: Group dengan titik asal di lantai (atau di permukaan
// dinding untuk prop dinding), bagian depan menghadap +Z pada rot 0.
import { Group, type Object3D } from 'three';
import { box, cylinder, sphere, torus } from '../shapes';
import type { MeshOpts, StyleKit } from '../style';

type Add = (geo: Parameters<StyleKit['add']>[1], color: string, x: number, y: number, z: number, opts?: MeshOpts) => Object3D;

const BOOKS = ['#a3202a', '#1f3a5f', '#d4a537', '#2f6b4f', '#6d3b6e', '#c4622d'];
const GLOW = (c: string, i = 1): MeshOpts => ({ outline: false, castShadow: false, emissive: c, emissiveIntensity: i });
const FLAT: MeshOpts = { outline: false, castShadow: false };

/** Bangun prop. `color` mengganti warna utama bila prop mendukungnya. */
export function buildProp(id: string, s: StyleKit, color?: string): Group {
  const g = new Group();
  g.name = id;
  const add: Add = (geo, c, x, y, z, opts = {}) => {
    const m = s.add(g, geo, c, opts);
    m.position.set(x, y, z);
    return m;
  };
  const b = (w: number, h: number, d: number, round = 0.25) => box(s, w, h, d, round);
  switch (id) {
    // ---------- perabot
    case 'meja_kantor_besar': {
      const wood = color ?? '#5e3a22';
      add(b(1.45, 0.07, 0.66, 0.12), wood, 0, 0.5, 0);
      add(b(1.4, 0.44, 0.06, 0.1), '#4d2f1c', 0, 0.24, 0.3);
      for (const sx of [-1, 1]) add(b(0.06, 0.46, 0.6, 0.1), '#4d2f1c', sx * 0.67, 0.23, 0);
      add(b(0.5, 0.06, 0.012, 0.2), '#d4af37', 0, 0.36, 0.335, { outlineScale: 0.5 });
      break;
    }
    case 'meja_kerja': {
      const top = color ?? '#c9a77c';
      add(b(1.0, 0.05, 0.55, 0.1), top, 0, 0.435, 0);
      add(b(0.96, 0.32, 0.04, 0.1), '#8c7458', 0, 0.25, 0.25);
      for (const sx of [-1, 1]) add(b(0.04, 0.42, 0.5, 0.1), '#8c7458', sx * 0.47, 0.21, 0);
      add(b(0.3, 0.3, 0.45, 0.1), '#9a8264', 0.3, 0.18, 0, { outlineScale: 0.6 }); // laci
      break;
    }
    case 'meja_rapat': {
      const top = color ?? '#6b4a33';
      add(b(1.4, 0.06, 2.1, 0.08), top, 0, 0.44, 0);
      for (const z of [-0.7, 0.7]) add(cylinder(s, 0.06, 0.09, 0.42), '#3a2a20', 0, 0.21, z);
      break;
    }
    case 'kursi_direktur': {
      const c = color ?? '#2b2023';
      add(b(0.5, 0.08, 0.46, 0.3), c, 0, 0.2, 0);
      add(b(0.5, 0.72, 0.1, 0.3), c, 0, 0.6, -0.24);
      for (const sx of [-1, 1]) add(b(0.06, 0.06, 0.36, 0.3), c, sx * 0.24, 0.32, 0);
      add(cylinder(s, 0.03, 0.03, 0.16), '#6a6a6a', 0, 0.09, 0);
      add(cylinder(s, 0.22, 0.22, 0.03), '#3a3a3a', 0, 0.02, 0);
      break;
    }
    case 'kursi_kantor': case 'kursi_rapat': {
      const c = color ?? (id === 'kursi_rapat' ? '#38465c' : '#3d3d44');
      add(b(0.42, 0.07, 0.4, 0.3), c, 0, 0.2, 0);
      add(b(0.42, 0.42, 0.07, 0.3), c, 0, 0.45, -0.2);
      add(cylinder(s, 0.025, 0.025, 0.16), '#7a7a7a', 0, 0.09, 0);
      add(cylinder(s, 0.19, 0.19, 0.025), '#333', 0, 0.015, 0);
      break;
    }
    case 'bangku_tunggu': {
      const c = color ?? '#3e7cb1';
      for (const x of [-0.5, 0, 0.5]) {
        add(b(0.42, 0.05, 0.38, 0.3), c, x, 0.22, 0);
        add(b(0.42, 0.36, 0.05, 0.3), c, x, 0.44, -0.18);
      }
      add(b(1.5, 0.04, 0.06), '#8a8a8a', 0, 0.18, 0);
      for (const x of [-0.7, 0.7]) add(b(0.05, 0.2, 0.32), '#8a8a8a', x, 0.1, 0);
      break;
    }
    case 'rak_buku': {
      add(b(0.9, 1.5, 0.34, 0.05), color ?? '#5b3d2a', 0, 0.75, 0);
      for (let shelf = 0; shelf < 3; shelf++) {
        add(b(0.82, 0.03, 0.3), '#4a3122', 0, 0.32 + shelf * 0.42, 0.04, FLAT);
        for (let k = 0; k < 6; k++) {
          const h = 0.22 + ((k * 7 + shelf * 3) % 5) * 0.025;
          add(b(0.09, h, 0.22, 0.15), BOOKS[(k + shelf * 2) % BOOKS.length]!, -0.33 + k * 0.115, 0.335 + shelf * 0.42 + h / 2, 0.06, { outlineScale: 0.5 });
        }
      }
      break;
    }
    case 'lemari_arsip': {
      const c = color ?? '#8d9499';
      add(b(0.5, 1.1, 0.5, 0.05), c, 0, 0.55, 0);
      for (let k = 0; k < 4; k++) {
        add(b(0.44, 0.005, 0.01), '#5d6366', 0, 0.27 + k * 0.26, 0.253, FLAT);
        add(b(0.12, 0.025, 0.02, 0.4), '#c9cdd0', 0, 0.2 + k * 0.26, 0.26, { outlineScale: 0.4 });
      }
      break;
    }
    case 'sekat_kubikel': {
      add(b(1.3, 0.85, 0.06, 0.08), color ?? '#6f8796', 0, 0.425, 0);
      add(b(1.32, 0.04, 0.08, 0.4), '#bfc6ca', 0, 0.87, 0);
      add(b(0.22, 0.16, 0.01), '#f3e9a8', -0.35, 0.62, 0.035, FLAT); // memo tempel
      add(b(0.16, 0.12, 0.01), '#f5b6c8', 0.3, 0.68, 0.035, FLAT);
      break;
    }
    case 'loket': {
      const c = color ?? '#2f6b4f';
      add(b(2.0, 0.55, 0.45, 0.05), c, 0, 0.275, 0);
      add(b(2.1, 0.05, 0.55, 0.2), '#e7e1d1', 0, 0.575, 0);
      // kaca + rangka + papan nomor
      add(b(2.0, 0.65, 0.02), '#cfe8f2', 0, 0.93, 0.05, { outline: false, castShadow: false, emissive: '#cfe8f2', emissiveIntensity: 0.15 });
      for (const x of [-1.0, 0, 1.0]) add(b(0.04, 0.7, 0.05), '#d8d8d8', x, 0.93, 0.05);
      add(b(2.05, 0.05, 0.06), '#d8d8d8', 0, 1.28, 0.05);
      add(b(0.5, 0.16, 0.03), '#1d3b30', -0.5, 1.4, 0.05);
      add(b(0.12, 0.08, 0.01), '#f6c343', -0.5, 1.4, 0.07, GLOW('#f6c343', 0.6));
      add(torus(s, 0.06, 0.012), '#9fa6aa', -0.5, 0.75, 0.065, FLAT); // lubang bicara
      break;
    }
    // ---------- dekorasi & peralatan
    case 'bendera': {
      add(cylinder(s, 0.018, 0.022, 1.9), '#c9c2b4', 0, 0.95, 0);
      add(sphere(s, 0.035), '#d4af37', 0, 1.92, 0);
      add(b(0.52, 0.17, 0.015, 0.1), '#d22630', 0.27, 1.7, 0, { outlineScale: 0.6 });
      add(b(0.52, 0.17, 0.015, 0.1), '#f5f3ee', 0.27, 1.53, 0, { outlineScale: 0.6 });
      add(cylinder(s, 0.12, 0.15, 0.06), '#3a3a3a', 0, 0.03, 0);
      break;
    }
    case 'tanaman_pot': {
      add(cylinder(s, 0.15, 0.11, 0.3), color ?? '#c86f3e', 0, 0.15, 0);
      add(sphere(s, 0.24), '#3f8a4a', 0, 0.48, 0);
      add(sphere(s, 0.17), '#4fa35b', -0.1, 0.66, 0.08);
      add(sphere(s, 0.15), '#367a40', 0.12, 0.62, -0.08);
      break;
    }
    case 'jendela_malam': case 'jendela_siang': {
      const night = id === 'jendela_malam';
      const sky = night ? '#18264a' : '#9fd3f0';
      add(b(1.3, 1.05, 0.08, 0.1), '#5b3d2a', 0, 0, 0);
      add(b(1.14, 0.89, 0.02), sky, 0, 0, 0.05, GLOW(sky, night ? 0.9 : 0.55));
      const bld = night ? '#0e1630' : '#c3d6e0';
      for (const [x, y, h] of [[-0.35, -0.3, 0.3], [-0.19, -0.33, 0.24], [-0.03, -0.28, 0.4], [0.15, -0.34, 0.22], [0.31, -0.31, 0.32]] as const) {
        add(b(0.13, h, 0.01, 0.05), bld, x, y + h / 2 - 0.12, 0.064, FLAT);
        if (night) for (let k = 0; k < 3; k++) add(b(0.02, 0.02, 0.005, 0.1), '#ffd479', x - 0.03 + (k % 2) * 0.05, y + 0.02 + k * 0.06, 0.07, GLOW('#ffd479'));
      }
      if (!night) add(sphere(s, 0.09), '#fff1b8', 0.35, 0.25, 0.062, GLOW('#fff1b8', 0.8));
      add(b(0.05, 0.89, 0.04), '#5b3d2a', 0, 0, 0.06);
      add(b(1.14, 0.05, 0.04), '#5b3d2a', 0, 0, 0.06);
      break;
    }
    case 'pintu': {
      add(b(0.95, 2.05, 0.06, 0.05), '#4f3727', 0, 1.025, 0);
      add(b(0.8, 1.95, 0.04, 0.05), color ?? '#8a5a3c', 0, 0.99, 0.03);
      add(sphere(s, 0.035), '#d4af37', 0.3, 0.95, 0.07);
      break;
    }
    case 'bingkai_foto': {
      add(b(0.5, 0.62, 0.05, 0.1), '#b08d3a', 0, 0, 0);
      add(b(0.4, 0.52, 0.02), '#e9e2cf', 0, 0, 0.03, FLAT);
      add(sphere(s, 0.09), '#7a5a48', 0, 0.06, 0.04, FLAT);
      add(b(0.24, 0.14, 0.01, 0.4), '#2b2b33', 0, -0.12, 0.04, FLAT);
      break;
    }
    case 'jam_dinding': {
      add(cylinder(s, 0.17, 0.17, 0.04), '#2b2b2b', 0, 0, 0).rotation.x = Math.PI / 2;
      add(cylinder(s, 0.15, 0.15, 0.01), '#f8f6ef', 0, 0, 0.022, FLAT).rotation.x = Math.PI / 2;
      add(b(0.012, 0.1, 0.005), '#1a1a1a', 0, 0.04, 0.03, FLAT);
      add(b(0.07, 0.012, 0.005), '#1a1a1a', 0.03, 0, 0.03, FLAT);
      break;
    }
    case 'kalender': {
      add(b(0.34, 0.44, 0.015, 0.05), '#ffffff', 0, 0, 0);
      add(b(0.34, 0.1, 0.02), color ?? '#c0392b', 0, 0.17, 0.005, FLAT);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) add(b(0.04, 0.035, 0.005), r === 2 && c === 3 ? '#c0392b' : '#d5d5d5', -0.12 + c * 0.06, 0.07 - r * 0.07, 0.01, FLAT);
      break;
    }
    case 'poster': {
      add(b(0.5, 0.7, 0.015, 0.05), color ?? '#2f6b8f', 0, 0, 0);
      add(sphere(s, 0.1), '#f6c343', 0, 0.12, 0.012, FLAT);
      add(b(0.36, 0.05, 0.005), '#ffffff', 0, -0.12, 0.01, FLAT);
      add(b(0.28, 0.03, 0.005), '#ffffff', 0, -0.2, 0.01, FLAT);
      break;
    }
    case 'papan_pengumuman': {
      add(b(0.9, 0.6, 0.04, 0.05), '#6b4a33', 0, 0, 0);
      add(b(0.82, 0.52, 0.02), '#c79a64', 0, 0, 0.02, FLAT);
      const notes = ['#ffffff', '#f3e9a8', '#ffffff', '#cde8f6', '#ffffff'];
      notes.forEach((c, k) => add(b(0.16, 0.2, 0.005), c, -0.3 + k * 0.15, (k % 2 ? -0.08 : 0.1), 0.035, FLAT).rotation.z = (k - 2) * 0.06);
      break;
    }
    case 'papan_tulis': {
      add(b(1.3, 0.8, 0.04, 0.05), '#b8bec2', 0, 0, 0);
      add(b(1.22, 0.72, 0.02), '#fbfbf8', 0, 0, 0.02, FLAT);
      for (let k = 0; k < 4; k++) add(b(0.12, 0.08 + k * 0.1, 0.005), '#3e7cb1', -0.35 + k * 0.2, -0.25 + (0.04 + k * 0.05), 0.035, FLAT);
      break;
    }
    case 'layar_proyektor': {
      add(b(1.6, 0.06, 0.08), '#3a3a3a', 0, 0.52, 0);
      add(b(1.5, 0.95, 0.01), '#f4f4f0', 0, 0, 0.02, GLOW('#f4f4f0', 0.3));
      // grafik batang menurun (satire)
      [0.45, 0.36, 0.25, 0.12].forEach((h, k) => add(b(0.16, h, 0.005), '#c0392b', -0.4 + k * 0.27, -0.35 + h / 2, 0.03, GLOW('#c0392b', 0.2)));
      add(b(0.9, 0.05, 0.005), '#1f3a5f', 0, 0.36, 0.03, FLAT);
      break;
    }
    case 'dispenser_air': {
      add(b(0.32, 0.8, 0.32, 0.15), '#e9edf0', 0, 0.4, 0);
      add(cylinder(s, 0.14, 0.14, 0.36), '#7fc4e8', 0, 0.98, 0, { emissive: '#7fc4e8', emissiveIntensity: 0.15 });
      add(b(0.06, 0.04, 0.04), '#c0392b', -0.06, 0.6, 0.17);
      add(b(0.06, 0.04, 0.04), '#3e7cb1', 0.06, 0.6, 0.17);
      break;
    }
    case 'printer': {
      add(b(0.6, 0.5, 0.45, 0.05), '#b9a98f', 0, 0.25, 0);
      add(b(0.5, 0.28, 0.42, 0.15), '#e2e2df', 0, 0.64, 0);
      add(b(0.32, 0.02, 0.2), '#ffffff', 0, 0.79, 0.12, FLAT);
      add(b(0.08, 0.03, 0.01), '#3fb950', 0.17, 0.7, 0.215, GLOW('#3fb950', 0.8));
      break;
    }
    case 'kipas_angin': {
      add(cylinder(s, 0.16, 0.18, 0.04), '#4a4a4a', 0, 0.02, 0);
      add(cylinder(s, 0.02, 0.02, 0.9), '#bdbdbd', 0, 0.47, 0);
      add(cylinder(s, 0.2, 0.2, 0.08), color ?? '#3e7cb1', 0, 0.95, 0.02).rotation.x = Math.PI / 2;
      break;
    }
    case 'mesin_antrian': {
      add(b(0.34, 1.0, 0.26, 0.1), '#e8e8e8', 0, 0.5, 0);
      add(b(0.26, 0.2, 0.02), '#1d3b30', 0, 0.82, 0.13, GLOW('#1d3b30', 0.3));
      add(b(0.1, 0.06, 0.02), '#f6c343', 0, 0.82, 0.145, GLOW('#f6c343', 0.8));
      add(b(0.12, 0.04, 0.03), '#c0392b', 0, 0.6, 0.14);
      break;
    }
    case 'tong_sampah': add(cylinder(s, 0.13, 0.1, 0.3), color ?? '#4f6d7a', 0, 0.15, 0); break;
    case 'lampu_meja': {
      add(cylinder(s, 0.07, 0.08, 0.025), '#2f6b4f', 0, 0.0125, 0);
      add(cylinder(s, 0.012, 0.012, 0.22), '#d4af37', 0, 0.12, 0);
      const shade = add(cylinder(s, 0.05, 0.11, 0.08), '#2f8a5a', 0.04, 0.245, 0.02, { emissive: '#2f8a5a', emissiveIntensity: 0.25 });
      shade.rotation.z = -0.3;
      add(sphere(s, 0.03), '#fff1c4', 0.06, 0.205, 0.03, GLOW('#ffe08a', 1.5));
      break;
    }
    // ---------- barang di meja
    case 'komputer': {
      add(b(0.42, 0.28, 0.03, 0.1), '#2a2a2e', 0, 0.22, 0);
      add(b(0.38, 0.24, 0.01), '#5fa8d3', 0, 0.22, 0.017, GLOW('#5fa8d3', 0.5));
      add(b(0.04, 0.08, 0.04), '#2a2a2e', 0, 0.04, -0.01);
      add(b(0.16, 0.012, 0.12), '#2a2a2e', 0, 0.006, -0.01);
      add(b(0.34, 0.015, 0.11, 0.2), '#d9d9d9', 0, 0.008, 0.16);
      break;
    }
    case 'laptop': {
      add(b(0.3, 0.015, 0.2, 0.15), '#b8bcc2', 0, 0.008, 0);
      const lid = add(b(0.3, 0.2, 0.012, 0.15), '#b8bcc2', 0, 0.1, -0.1);
      lid.rotation.x = -0.25;
      break;
    }
    case 'tumpukan_kertas': {
      for (let k = 0; k < 6; k++) add(b(0.22, 0.035, 0.3, 0.05), k % 2 ? '#f1efe8' : '#fbfaf6', (k % 3) * 0.008, 0.018 + k * 0.036, (k % 2) * 0.01, { outlineScale: 0.4 }).rotation.y = (k % 3 - 1) * 0.05;
      add(b(0.23, 0.04, 0.31, 0.1), '#d9a441', 0, 0.23, 0, { outlineScale: 0.4 });
      break;
    }
    case 'telepon_meja': {
      add(b(0.16, 0.05, 0.12, 0.3), '#2a2a2e', 0, 0.025, 0);
      add(b(0.18, 0.04, 0.05, 0.5), '#2a2a2e', 0, 0.07, -0.02);
      break;
    }
    case 'papan_nama': add(b(0.24, 0.06, 0.04, 0.2), '#d4af37', 0, 0.03, 0); break;
    // ---------- barang yang dipegang (titik asal = genggaman)
    case 'kertas': add(b(0.12, 0.002, 0.16, 0.05), '#fbfaf6', 0, 0, 0.06, { outlineScale: 0.3 }); break;
    case 'map': add(b(0.13, 0.012, 0.17, 0.1), color ?? '#d9a441', 0, 0, 0.07, { outlineScale: 0.4 }); break;
    case 'cangkir': {
      add(cylinder(s, 0.03, 0.025, 0.06), '#f5f3ee', 0, 0.01, 0.03);
      add(torus(s, 0.015, 0.005), '#f5f3ee', 0.035, 0.012, 0.03, FLAT).rotation.y = Math.PI / 2;
      break;
    }
    case 'hp': add(b(0.05, 0.1, 0.01, 0.2), '#1b1b1f', 0, 0.02, 0.03); break;
    case 'pulpen': add(cylinder(s, 0.006, 0.006, 0.12), '#1f3a5f', 0, 0.02, 0.02).rotation.x = 0.4; break;
    case 'stempel': {
      add(cylinder(s, 0.02, 0.02, 0.06), '#5b3d2a', 0, 0.03, 0.02);
      add(b(0.05, 0.02, 0.05, 0.2), '#c0392b', 0, -0.01, 0.02);
      break;
    }
    default: throw new Error(`Prop "${id}" belum punya builder`);
  }
  return g;
}
