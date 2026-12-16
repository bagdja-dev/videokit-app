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
    const eyeY = 228, eyeDX = 74;
    const ry = expr === 'kaget' ? 50 : 42, rx = expr === 'kaget' ? 36 : 33;
    const pupil = expr === 'kaget' ? 13 : 19;

    // Pipi merona (senang / malu-malu).
    if (expr === 'senang') {
      c.fillStyle = 'rgba(240, 110, 110, 0.35)';
      for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(256 + sx * 118, 318, 34, 20, 0, 0, Math.PI * 2); c.fill(); }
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
      c.fillStyle = INK;
      c.beginPath();
      c.arc(ex + gx * 13, eyeY + gy * 12 + 4, pupil, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(ex + gx * 13 - pupil * 0.35, eyeY + gy * 12 - pupil * 0.3, pupil * 0.32, 0, Math.PI * 2);
      c.fill();
      // kelopak: kedip, marah (miring ke dalam), sedih (turun ke luar), senang (pipi naik)
      c.fillStyle = this.skin;
      const top = eyeY - ry - 2, h = ry * 2 + 4;
      if (blink > 0) c.fillRect(ex - rx - 2, top, rx * 2 + 4, h * blink);
      if (expr === 'marah') {
        c.beginPath();
        c.moveTo(ex - rx - 4, top); c.lineTo(ex + rx + 4, top);
        c.lineTo(ex + rx + 4, top + (side < 0 ? h * 0.5 : h * 0.1));
        c.lineTo(ex - rx - 4, top + (side < 0 ? h * 0.1 : h * 0.5));
        c.fill();
      }
      if (expr === 'sedih') {
        c.beginPath();
        c.moveTo(ex - rx - 4, top); c.lineTo(ex + rx + 4, top);
        c.lineTo(ex + rx + 4, top + (side < 0 ? h * 0.12 : h * 0.38));
        c.lineTo(ex - rx - 4, top + (side < 0 ? h * 0.38 : h * 0.12));
        c.fill();
      }
      if (expr === 'senang') { c.beginPath(); c.ellipse(ex, eyeY + ry * 1.25, rx * 1.6, ry * 0.85, 0, 0, Math.PI * 2); c.fill(); }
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

      // alis
      c.lineWidth = 13;
      const by = eyeY - ry - (expr === 'kaget' ? 40 : 22);
      const inner = expr === 'marah' ? 18 : expr === 'sedih' ? -16 : 0;
      const outer = expr === 'marah' ? -8 : expr === 'sedih' ? 10 : 0;
      c.beginPath();
      c.moveTo(ex - side * 36, by + inner);
      c.quadraticCurveTo(ex, by - 8 + (inner + outer) / 2, ex + side * 38, by + outer);
      c.stroke();
    }

    this.drawMouth(mouth, expr);
  }

  private drawMouth(m: Viseme, expr: Expression): void {
    const c = this.ctx;
    const mx = 256, my = 366;
    c.strokeStyle = INK;
    c.lineWidth = 7;
    if (this.facialHair !== 'tidak_ada') {
      const thick = this.facialHair === 'kumis_tebal';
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
    switch (m) {
      case 'A': return open(66, 52);
      case 'O': return open(42, 46);
      case 'U': return open(28, 28);
      case 'E': return open(64, 28);
      case 'I': return open(78, 18);
      default: break;
    }
    c.beginPath();
    if (expr === 'senang') { c.moveTo(mx - 40, my - 8); c.quadraticCurveTo(mx, my + 30, mx + 40, my - 8); c.stroke(); }
    else if (expr === 'kaget') open(30, 36);
    else if (expr === 'marah' || expr === 'sedih') { c.moveTo(mx - 32, my + 10); c.quadraticCurveTo(mx, my - 12, mx + 32, my + 10); c.stroke(); }
    else { c.moveTo(mx - 26, my); c.quadraticCurveTo(mx, my + 6, mx + 26, my); c.stroke(); }
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshToonMaterial).dispose();
  }
}
