// Primitif geometri sesuai gaya: toy = halus & membulat, flat = low-poly bersudut.
import { BoxGeometry, CapsuleGeometry, CylinderGeometry, type BufferGeometry, SphereGeometry, TorusGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { StyleKit } from './style';

export const box = (s: StyleKit, w: number, h: number, d: number, round = 0.25): BufferGeometry =>
  s.id === 'toy' ? new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * round) : new BoxGeometry(w, h, d);

export const sphere = (s: StyleKit, r: number): BufferGeometry =>
  new SphereGeometry(r, s.radial, Math.max(5, Math.round(s.radial * 0.66)));

/** Kapsul vertikal; `len` = panjang bagian lurus (tanpa tutup). */
export const capsule = (s: StyleKit, r: number, len: number): BufferGeometry =>
  new CapsuleGeometry(r, len, s.capSegments, s.radial);

export const cylinder = (s: StyleKit, rTop: number, rBottom: number, h: number): BufferGeometry =>
  new CylinderGeometry(rTop, rBottom, h, s.radial);

export const torus = (s: StyleKit, r: number, tube: number, arc = Math.PI * 2): BufferGeometry =>
  new TorusGeometry(r, tube, Math.max(4, Math.round(s.radial / 3)), s.radial * 2, arc);

/** Tudung bola dari puncak sampai sudut `thetaLength` (rambut / topi). */
export const sphereCap = (s: StyleKit, r: number, thetaLength: number): BufferGeometry =>
  new SphereGeometry(r, s.radial, Math.max(4, Math.round(s.radial * 0.5)), 0, Math.PI * 2, 0, thetaLength);
