// Identitas visual kit (overview §9 risiko "gaya primitif murahan", AS-D3): dua varian untuk dibandingkan di F0.
// toy  = bentuk membulat halus + toon shading 3 tingkat + outline gelap (inverted hull).
// flat = low-poly, flat shading, tanpa outline.
import {
  BackSide, Color, DataTexture, type BufferGeometry, type Material, Mesh, MeshLambertMaterial, MeshToonMaterial,
  NearestFilter, type Object3D, RedFormat, ShaderMaterial,
} from 'three';
import type { StyleId } from './types';

export interface StyleKit {
  id: StyleId;
  /** Segmen lingkar untuk bola/kapsul/silinder. */
  radial: number;
  capSegments: number;
  outline: number;
  /** Peta gradasi toon (null untuk gaya flat) — dipakai juga oleh tekstur wajah. */
  gradient: DataTexture | null;
  material(color: string, opts?: { emissive?: string; emissiveIntensity?: number }): Material;
  /** Tambah mesh (+ outline bila gaya memakainya) ke parent. */
  add(parent: Object3D, geometry: BufferGeometry, color: string, opts?: MeshOpts): Mesh;
  dispose(): void;
}

export interface MeshOpts {
  outline?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
  /** Ketebalan outline relatif (kalikan ketebalan gaya). */
  outlineScale?: number;
}

const OUTLINE_COLOR = new Color('#231a22');

function outlineMaterial(thickness: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { thickness: { value: thickness }, color: { value: OUTLINE_COLOR } },
    vertexShader: 'uniform float thickness; void main(){ vec3 p = position + normalize(normal) * thickness; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
    fragmentShader: 'uniform vec3 color; void main(){ gl_FragColor = vec4(color, 1.0); }',
    side: BackSide,
  });
}

export function createStyle(id: StyleId): StyleKit {
  const toy = id === 'toy';
  let gradient: DataTexture | null = null;
  if (toy) {
    gradient = new DataTexture(new Uint8Array([95, 175, 255]), 3, 1, RedFormat);
    gradient.minFilter = NearestFilter;
    gradient.magFilter = NearestFilter;
    gradient.needsUpdate = true;
  }
  const materials = new Map<string, Material>();
  const outlines = new Map<number, ShaderMaterial>();
  const outlineBase = toy ? 0.0065 : 0;

  const material: StyleKit['material'] = (color, opts = {}) => {
    const key = `${color}|${opts.emissive ?? ''}|${opts.emissiveIntensity ?? 0}`;
    let m = materials.get(key);
    if (!m) {
      const common = { color: new Color(color), emissive: new Color(opts.emissive ?? '#000000'), emissiveIntensity: opts.emissiveIntensity ?? 1 };
      m = toy ? new MeshToonMaterial({ ...common, gradientMap: gradient! }) : new MeshLambertMaterial({ ...common, flatShading: true });
      materials.set(key, m);
    }
    return m;
  };

  const outlineFor = (scale: number) => {
    const k = Math.round(scale * 100);
    let m = outlines.get(k);
    if (!m) { m = outlineMaterial(outlineBase * scale); outlines.set(k, m); }
    return m;
  };

  return {
    id,
    radial: toy ? 24 : 7,
    capSegments: toy ? 8 : 2,
    outline: outlineBase,
    gradient,
    material,
    add(parent, geometry, color, opts = {}) {
      const mesh = new Mesh(geometry, material(color, opts));
      mesh.castShadow = opts.castShadow ?? true;
      mesh.receiveShadow = opts.receiveShadow ?? true;
      parent.add(mesh);
      if (outlineBase > 0 && (opts.outline ?? true)) {
        const o = new Mesh(geometry, outlineFor(opts.outlineScale ?? 1));
        o.castShadow = false;
        o.receiveShadow = false;
        mesh.add(o);
      }
      return mesh;
    },
    dispose() {
      materials.forEach((m) => m.dispose());
      outlines.forEach((m) => m.dispose());
      gradient?.dispose();
    },
  };
}
