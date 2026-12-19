// Wajah 2.5D (AS-D4): mata, alis, mulut digambar di tekstur kanvas yang menempel pada "cangkang" bola di depan
// kepala. Ekspresi & bentuk mulut lip-sync cukup menggambar ulang kanvas (hanya bila keadaan berubah).
import { CanvasTexture, Mesh, MeshToonMaterial, MeshLambertMaterial, SRGBColorSpace, SphereGeometry, Vector3, type DataTexture } from 'three';
import type { Expression, FacialHair, Viseme } from '../types';

export const FACE = { phiLength: 2.3, thetaStart: 0.72, thetaLength: 1.55 } as const;
const SIZE = 512;
const INK = '#2a1b1f';

/** Titik pada permukaan kepala untuk koordinat tekstur wajah (u kiri→kanan pandangan penonton, v atas→bawah). */
export function facePoint(u: number, v: number, radius: number): Vector3 {
  const phi = Math.PI / 2 - FACE.phiLength / 2 + u * FACE.phiLength;
  const theta = FACE.thetaStart + v * FACE.thetaLength;
  return new Vector3(-radius * Math.cos(phi) * Math.sin(theta), radius * Math.cos(theta), radius * Math.sin(phi) * Math.sin(theta));
}

/** Parameter gambar mata/alis per ekspresi (piksel pada tekstur 512). */
interface ExprLook {
  eyeW: number; eyeH: number; pupil: number; pupilDX: number; pupilDY: number;
  /** Kelopak atas turun (0..1) & kemiringan (+ = sisi dalam lebih rendah / marah, − = sisi luar / sedih). */
  lid: number; lidTilt: number; cheek: boolean;
  browY: number; browIn: number; browOut: number;
  blush: number; sweat: boolean;
}
const BASE_LOOK: ExprLook = { eyeW: 1, eyeH: 1, pupil: 19, pupilDX: 0, pupilDY: 0, lid: 0, lidTilt: 0, cheek: false, browY: 0, browIn: 0, browOut: 0, blush: 0, sweat: false };
export const EXPR_LOOK: Record<Expression, ExprLook> = {
  netral: BASE_LOOK,
  senang: { ...BASE_LOOK, cheek: true, blush: 0.35, browY: -4 },
  sedih: { ...BASE_LOOK, lidTilt: -0.26, browIn: -16, browOut: 10, pupilDY: 4 },
  marah: { ...BASE_LOOK, lidTilt: 0.4, browIn: 18, browOut: -8, pupil: 16 },
  kaget: { ...BASE_LOOK, eyeW: 1.1, eyeH: 1.2, pupil: 12, browY: -18 },
  bingung: { ...BASE_LOOK, pupilDX: -3, browIn: -4, browOut: 6 },
  curiga: { ...BASE_LOOK, lid: 0.42, pupil: 16, browIn: 10, browOut: 0, pupilDX: 4 },
  malu: { ...BASE_LOOK, lid: 0.18, blush: 0.6, pupilDY: 7, browIn: -10, browOut: 6, sweat: true },
  panik: { ...BASE_LOOK, eyeW: 1.08, eyeH: 1.15, pupil: 9, browY: -12, browIn: -14, browOut: 8, sweat: true },
  datar: { ...BASE_LOOK, lid: 0.5, pupil: 17, browY: 4 },
};

export interface FaceState { expression: Expression; mouth: Viseme; blink: number; gaze: [number, number] }

export class FaceRig {
  readonly mesh: Mesh;
  private readonly canvas = new OffscreenCanvas(SIZE, SIZE);
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly texture = new CanvasTexture(this.canvas);
  private key = '';

  constructor(headRadius: number, private readonly skin: string, private readonly facialHair: FacialHair, gradient: DataTexture | null) {
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    const geo = new SphereGeometry(headRadius * 1.012, 40, 28, Math.PI / 2 - FACE.phiLength / 2, FACE.phiLength, FACE.thetaStart, FACE.thetaLength);
    const mat = gradient
      ? new MeshToonMaterial({ map: this.texture, transparent: true, gradientMap: gradient, depthWrite: false })
      : new MeshLambertMaterial({ map: this.texture, transparent: true, depthWrite: false });
    this.mesh = new Mesh(geo, mat);
    this.mesh.renderOrder = 1;
    this.update({ expression: 'netral', mouth: '-', blink: 0, gaze: [0, 0] });
  }

  update(s: FaceState): void {
    const blink = Math.round(s.blink * 6) / 6;
    const gx = Math.round(s.gaze[0] * 8) / 8, gy = Math.round(s.gaze[1] * 8) / 8;
    const key = `${s.expression}|${s.mouth}|${blink}|${gx}|${gy}`;
    if (key === this.key) return;
    this.key = key;
    this.draw(s.expression, s.mouth, blink, gx, gy);
    this.texture.needsUpdate = true;
  }

  private draw(expr: Expression, mouth: Viseme, blink: number, gx: number, gy: number): void {
    const c = this.ctx;
    c.clearRect(0, 0, SIZE, SIZE);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const L = EXPR_LOOK[expr];
    const eyeY = 228, eyeDX = 74;
    const ry = 42 * L.eyeH, rx = 33 * L.eyeW;
    const pupil = L.pupil;

    // Pipi merona (senang / malu).
    if (L.blush > 0) {
      c.fillStyle = `rgba(240, 110, 110, ${L.blush})`;
      for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(256 + sx * 118, 318, 36, 20, 0, 0, Math.PI * 2); c.fill(); }
    }
    // Keringat (panik / malu).
    if (L.sweat) {
      c.fillStyle = '#8fd0ff';
      c.strokeStyle = INK;
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(392, 120); c.quadraticCurveTo(412, 160, 392, 172); c.quadraticCurveTo(372, 160, 392, 120);
      c.fill(); c.stroke();
    }

    for (const side of [-1, 1] as const) {
      const ex = 256 + side * eyeDX;
      c.save();
      c.beginPath();
      c.ellipse(ex, eyeY, rx, ry, 0, 0, Math.PI * 2);
      c.fillStyle = '#ffffff';
      c.fill();
      c.clip();
      // pupil mengikuti arah pandang (penonton melihat dari depan: gaze yaw + = kiri tokoh = kanan layar)
      const px = ex + gx * 13 + L.pupilDX * side, py = eyeY + gy * 12 + 4 + L.pupilDY;
      c.fillStyle = INK;
      c.beginPath();
      c.arc(px, py, pupil, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(px - pupil * 0.35, py - pupil * 0.34, pupil * 0.32, 0, Math.PI * 2);
      c.fill();
      // Kelopak: kedip + kelopak atas ekspresi (miring ke dalam/luar) + pipi naik (senyum mata).
      c.fillStyle = this.skin;
      const top = eyeY - ry - 2, h = ry * 2 + 4;
      const lid = Math.max(blink, L.lid);
      if (lid > 0) c.fillRect(ex - rx - 2, top, rx * 2 + 4, h * lid);
      if (L.lidTilt !== 0) {
        const inner = L.lidTilt > 0 ? h * L.lidTilt : 0, outer = L.lidTilt < 0 ? -h * L.lidTilt : 0;
        c.beginPath();
        c.moveTo(ex - rx - 4, top); c.lineTo(ex + rx + 4, top);
        c.lineTo(ex + rx + 4, top + h * lid + (side < 0 ? inner : outer));
        c.lineTo(ex - rx - 4, top + h * lid + (side < 0 ? outer : inner));
        c.fill();
      }
      if (L.cheek) { c.beginPath(); c.ellipse(ex, eyeY + ry * 1.25, rx * 1.6, ry * 0.85, 0, 0, Math.PI * 2); c.fill(); }
      c.restore();
      // garis tepi mata
      c.strokeStyle = INK;
      c.lineWidth = 6;
      c.beginPath();
      c.ellipse(ex, eyeY, rx, ry, 0, 0, Math.PI * 2);
      c.stroke();
      if (blink >= 0.99) {
        c.beginPath(); c.moveTo(ex - rx, eyeY + 4); c.quadraticCurveTo(ex, eyeY + 16, ex + rx, eyeY + 4); c.stroke();
      }

      // alis: inner/outer = turun (+) / naik (−) dalam piksel; bingung = satu alis naik.
      c.lineWidth = 13;
      const lift = L.browY + (expr === 'bingung' && side > 0 ? -18 : 0);
      const by = eyeY - ry - 22 + lift;
      c.beginPath();
      c.moveTo(ex - side * 36, by + L.browIn);
      c.quadraticCurveTo(ex, by - 8 + (L.browIn + L.browOut) / 2, ex + side * 38, by + L.browOut);
      c.stroke();
    }

    if (expr === 'marah') {
      // urat kesal di dahi
      c.strokeStyle = '#c0392b';
      c.lineWidth = 7;
      const x = 150, y = 112;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        c.beginPath(); c.moveTo(x + dx * 6, y + dy * 6); c.quadraticCurveTo(x + dx * 10, y + dy * 10, x + dx * 22, y + dy * 6); c.stroke();
      }
    }
    if (expr === 'panik' || expr === 'sedih') {
      // garis bayangan di bawah mata
      c.strokeStyle = 'rgba(42,27,31,0.35)';
      c.lineWidth = 4;
      for (const sx of [-1, 1]) { c.beginPath(); c.moveTo(256 + sx * 54, eyeY + ry + 14); c.quadraticCurveTo(256 + sx * 74, eyeY + ry + 22, 256 + sx * 94, eyeY + ry + 14); c.stroke(); }
    }

    this.drawMouth(mouth, expr);
  }

  private drawMouth(m: Viseme, expr: Expression): void {
    const c = this.ctx;
    const mx = 256, my = 366;
    c.strokeStyle = INK;
    c.lineWidth = 7;
    const fh = this.facialHair;
    if (fh === 'jenggot' || fh === 'brewok') {
      c.fillStyle = '#2b1b14';
      c.globalAlpha = fh === 'brewok' ? 0.85 : 1;
      c.beginPath();
      if (fh === 'brewok') { c.moveTo(118, 300); c.quadraticCurveTo(140, 470, 256, 482); c.quadraticCurveTo(372, 470, 394, 300); c.quadraticCurveTo(320, 420, 256, 420); c.quadraticCurveTo(192, 420, 118, 300); }
      else c.ellipse(mx, 440, 44, 34, 0, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
    }
    if (fh === 'kumis' || fh === 'kumis_tebal' || fh === 'brewok') {
      const thick = fh !== 'kumis';
      c.fillStyle = '#2b1b14';
      for (const sx of [-1, 1]) {
        c.beginPath();
        c.ellipse(mx + sx * (thick ? 30 : 24), my - 34, thick ? 36 : 26, thick ? 15 : 9, sx * 0.25, 0, Math.PI * 2);
        c.fill();
      }
    }
    const open = (w: number, h: number) => {
      c.fillStyle = '#5a1f26';
      c.beginPath();
      c.ellipse(mx, my, w / 2, h / 2, 0, 0, Math.PI * 2);
      c.fill();
      if (h > 26) {
        c.save(); c.clip();
        c.fillStyle = '#d9636b';
        c.beginPath(); c.ellipse(mx, my + h * 0.42, w * 0.32, h * 0.3, 0, 0, Math.PI * 2); c.fill();
        c.restore();
      }
      c.stroke();
    };
    // Bicara: ukuran viseme sedikit dipengaruhi ekspresi (senang lebih lebar, sedih lebih sempit).
    const k = expr === 'senang' ? 1.12 : expr === 'sedih' || expr === 'malu' ? 0.85 : 1;
    switch (m) {
      case 'A': return open(66 * k, 52);
      case 'O': return open(42 * k, 46);
      case 'U': return open(28 * k, 28);
      case 'E': return open(64 * k, 28);
      case 'I': return open(78 * k, 18);
      default: break;
    }
    c.beginPath();
    switch (expr) {
      case 'senang': // senyum lebar, gigi terlihat
        c.fillStyle = '#5a1f26';
        c.moveTo(mx - 44, my - 10); c.quadraticCurveTo(mx, my + 44, mx + 44, my - 10); c.closePath(); c.fill(); c.stroke();
        c.fillStyle = '#ffffff';
        c.fillRect(mx - 30, my - 8, 60, 9);
        return;
      case 'kaget': return open(30, 36);
      case 'panik': // mulut bergelombang
        c.moveTo(mx - 34, my + 4);
        for (let i = 1; i <= 6; i++) c.lineTo(mx - 34 + i * 11.3, my + (i % 2 ? -6 : 6));
        c.stroke();
        return;
      case 'marah': case 'sedih':
        c.moveTo(mx - 32, my + 10); c.quadraticCurveTo(mx, my - 12, mx + 32, my + 10); c.stroke(); return;
      case 'curiga': // senyum miring
        c.moveTo(mx - 26, my + 4); c.quadraticCurveTo(mx + 4, my + 6, mx + 30, my - 8); c.stroke(); return;
      case 'bingung':
        c.moveTo(mx - 24, my + 4); c.quadraticCurveTo(mx - 6, my - 6, mx + 6, my + 2); c.quadraticCurveTo(mx + 16, my + 8, mx + 24, my - 2); c.stroke(); return;
      case 'malu':
        c.moveTo(mx - 16, my); c.quadraticCurveTo(mx, my + 8, mx + 16, my); c.stroke(); return;
      case 'datar':
        c.moveTo(mx - 28, my + 2); c.lineTo(mx + 28, my + 2); c.stroke(); return;
      default:
        c.moveTo(mx - 26, my); c.quadraticCurveTo(mx, my + 8, mx + 26, my); c.stroke();
    }
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshToonMaterial).dispose();
  }
}
