// Lapisan prosedural posisi (overview §4.2): berjalan antar titik muncul, berdiri dari / duduk ke kursi.
// Fungsi murni dari waktu → deterministik. Jalur lurus (tanpa menghindari perabot): penempatan titik di lokasi
// yang menjaga jalur tetap masuk akal.

export interface Place { x: number; z: number; seat?: { height: number; yaw: number } }

export interface LocoMove { start: number; to: string; speed?: number }

/** Kecepatan jalan default (m/dtk) untuk tokoh mainan ±1 m. */
export const WALK_SPEED = 0.75;
/** Panjang satu langkah (m) — fase ayunan kaki dari jarak tempuh. */
export const STRIDE = 0.3;
export const STAND_UP_SEC = 0.55;
export const SIT_DOWN_SEC = 0.6;
const RAMP = 0.22;

interface Segment {
  /** Berdiri dulu bila sedang duduk. */
  standFrom?: number;
  t0: number;
  t1: number;
  from: Place;
  to: Place;
  /** Duduk setelah tiba (tujuan berupa kursi). */
  sitUntil?: number;
}

export interface LocoState {
  x: number;
  z: number;
  /** 0 = berdiri, 1 = duduk. */
  sit: number;
  seat?: { height: number; yaw: number };
  /** Bobot siklus jalan 0..1 & fasenya (radian). */
  walk: number;
  phase: number;
  /** Arah jalan (radian, rotasi Y) saat berjalan. */
  travelYaw: number;
}

const smooth = (u: number) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };

export class Locomotion {
  private readonly segments: Segment[] = [];
  private readonly initial: Place;
  private readonly initialSit: boolean;

  constructor(start: string, pose: 'berdiri' | 'duduk' | undefined, moves: LocoMove[], places: Record<string, Place>) {
    const p0 = places[start];
    if (!p0) throw new Error(`titik "${start}" tidak ada`);
    this.initial = p0;
    this.initialSit = pose === 'duduk' && !!p0.seat;
    let cur = p0, seated = this.initialSit, free = 0;
    for (const m of [...moves].sort((a, b) => a.start - b.start)) {
      const to = places[m.to];
      if (!to || m.to === undefined) continue;
      let t = Math.max(m.start, free);
      const seg: Partial<Segment> = { from: cur, to };
      if (seated) { seg.standFrom = t; t += STAND_UP_SEC; }
      const dist = Math.hypot(to.x - cur.x, to.z - cur.z);
      seg.t0 = t;
      seg.t1 = t + Math.max(0.4, dist / (m.speed ?? WALK_SPEED));
      free = seg.t1;
      if (to.seat) { seg.sitUntil = seg.t1 + SIT_DOWN_SEC; free = seg.sitUntil; }
      this.segments.push(seg as Segment);
      cur = to;
      seated = !!to.seat;
    }
  }

  /** Waktu (detik) tokoh selesai semua perpindahan. */
  get busyUntil(): number { return this.segments.length ? Math.max(...this.segments.map((s) => s.sitUntil ?? s.t1)) : 0; }

  at(t: number): LocoState {
    let place = this.initial;
    let sit = this.initialSit ? 1 : 0;
    for (const s of this.segments) {
      const startT = s.standFrom ?? s.t0;
      if (t < startT) break;
      // berdiri
      if (s.standFrom !== undefined && t < s.t0) {
        return { x: s.from.x, z: s.from.z, sit: 1 - smooth((t - s.standFrom) / STAND_UP_SEC), seat: s.from.seat, walk: 0, phase: 0, travelYaw: 0 };
      }
      const dx = s.to.x - s.from.x, dz = s.to.z - s.from.z;
      const dist = Math.hypot(dx, dz);
      const travelYaw = dist > 1e-6 ? Math.atan2(dx, dz) : 0;
      if (t < s.t1) {
        const dur = s.t1 - s.t0;
        const u = (t - s.t0) / dur;
        // Profil kecepatan: percepatan & perlambatan singkat (RAMP dtk), konstan di tengah.
        const r = Math.min(RAMP / dur, 0.45);
        const vmax = 1 / (1 - r);
        let f: number;
        if (u < r) f = (vmax * u * u) / (2 * r);
        else if (u > 1 - r) f = 1 - (vmax * (1 - u) * (1 - u)) / (2 * r);
        else f = vmax * (u - r / 2);
        const d = f * dist;
        const walk = Math.min(1, (t - s.t0) / RAMP, (s.t1 - t) / RAMP + 0.15);
        return { x: s.from.x + dx * f, z: s.from.z + dz * f, sit: 0, walk: Math.max(0, walk), phase: (d / STRIDE) * Math.PI, travelYaw };
      }
      place = s.to;
      sit = s.sitUntil !== undefined ? smooth((t - s.t1) / SIT_DOWN_SEC) : 0;
    }
    return { x: place.x, z: place.z, sit, seat: place.seat, walk: 0, phase: 0, travelYaw: 0 };
  }

  /** Bobot arah jalan untuk menentukan arah hadap (0 = arah hadap normal, 1 = arah jalan). */
  heading(t: number): number {
    for (const s of this.segments) {
      if (t < s.t0 - RAMP) break;
      if (t <= s.t1 + 0.35) {
        if (t < s.t0) return smooth((t - (s.t0 - RAMP)) / RAMP);
        if (t <= s.t1) return 1;
        return 1 - smooth((t - s.t1) / 0.35);
      }
    }
    return 0;
  }

  /** Arah jalan segmen terakhir yang sudah/sedang ditempuh pada t (untuk transisi arah hadap). */
  travelYawAt(t: number): number {
    let yaw = 0;
    for (const s of this.segments) {
      if (t < s.t0 - RAMP) break;
      yaw = Math.atan2(s.to.x - s.from.x, s.to.z - s.from.z);
    }
    return yaw;
  }
}
