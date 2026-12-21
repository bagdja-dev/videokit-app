// Operasi edit manual per beat/scene (AS-D17–AS-D20). Murni: episode masuk → episode baru keluar. Tiap edit
// menandai bagian itu `locked` supaya revisi sutradara tidak menimpanya (AS-D18). Dipakai lab & editor F3.
import { resolveLocation, spawnsOf } from './environment/catalog';
import { compileEpisode } from './timeline';
import type { AnimEpisode, ActorPlacement, BeatGesture, BeatLock, BeatSpec, CameraSpec, ObjectActionCue, OverlaySpec, SceneLock, SceneSpec } from './types';

function withScene(ep: AnimEpisode, si: number, fn: (s: SceneSpec) => void): AnimEpisode {
  const next = structuredClone(ep);
  fn(next.scenes[si]!);
  return next;
}

function withBeat(ep: AnimEpisode, si: number, bi: number, fn: (b: BeatSpec) => void): AnimEpisode {
  return withScene(ep, si, (s) => fn(s.beats[bi]!));
}

function lockBeat(b: BeatSpec, part: BeatLock): void {
  if (!b.locked?.includes(part)) b.locked = [...(b.locked ?? []), part];
}

function lockScene(s: SceneSpec, part: SceneLock): void {
  if (!s.locked?.includes(part)) s.locked = [...(s.locked ?? []), part];
}

/** Kamera yang berlaku di beat: kamera khusus beat, atau kamera scene. */
export function beatCamera(ep: AnimEpisode, si: number, bi: number): { camera: CameraSpec; own: boolean } {
  const s = ep.scenes[si]!;
  const b = s.beats[bi]!;
  return b.camera ? { camera: b.camera, own: true } : { camera: s.camera, own: false };
}

/** Kamera khusus beat (cut di awal beat). undefined = kembali ke kamera scene. */
export function setBeatCamera(ep: AnimEpisode, si: number, bi: number, camera: CameraSpec | undefined): AnimEpisode {
  return withBeat(ep, si, bi, (b) => {
    if (camera) b.camera = cleanCamera(camera);
    else delete b.camera;
    lockBeat(b, 'camera');
  });
}

export function setSceneCamera(ep: AnimEpisode, si: number, camera: CameraSpec): AnimEpisode {
  return withScene(ep, si, (s) => {
    s.camera = cleanCamera(camera);
    lockScene(s, 'camera');
  });
}

/** Setel teks overlay episode (semua scene). Objek kosong menghapus overlay global. */
export function setEpisodeOverlay(ep: AnimEpisode, overlay: OverlaySpec): AnimEpisode {
  const next = structuredClone(ep);
  next.overlay = structuredClone(overlay);
  return next;
}

/** Buang penyetelan bernilai netral & field yang tidak berlaku untuk preset. */
function cleanCamera(c: CameraSpec): CameraSpec {
  const out: CameraSpec = { preset: c.preset };
  if (c.target) out.target = c.target;
  if (c.preset === 'over_shoulder' && c.from) out.from = c.from;
  if (c.motion && c.motion !== 'static') out.motion = c.motion;
  if (c.intensity !== undefined && c.motion && c.motion !== 'static') out.intensity = c.intensity;
  if (c.orbit) out.orbit = Math.round(c.orbit);
  if (c.tilt) out.tilt = Math.round(c.tilt);
  if (c.zoom && Math.abs(c.zoom - 1) > 0.01) out.zoom = Math.round(c.zoom * 100) / 100;
  if (c.shift && (c.shift[0] || c.shift[1])) out.shift = [round2(c.shift[0]), round2(c.shift[1])];
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Ubah penempatan tokoh di scene (titik, pose, geser halus, facing scene). */
export function setSceneActor(ep: AnimEpisode, si: number, character: string, patch: Partial<ActorPlacement>): AnimEpisode {
  return withScene(ep, si, (s) => {
    const a = s.actors.find((x) => x.character === character);
    if (!a) return;
    Object.assign(a, patch);
    for (const k of ['facing', 'offset', 'pose', 'rotate', 'headRotate'] as const) if (a[k] === undefined) delete a[k];
    if (a.rotate !== undefined) a.rotate = Math.round(a.rotate);
    if (a.headRotate !== undefined) {
      a.headRotate = Math.round(a.headRotate);
      if (a.headRotate === 0) delete a.headRotate;
    }
    if (a.pose === 'duduk' || (a.offset && !a.offset[0] && !a.offset[1])) delete a.offset;
    // Titik yang sudah dipakai tokoh lain: tukar tempat.
    if (patch.spawn) {
      const other = s.actors.find((x) => x !== a && x.spawn === patch.spawn);
      const prev = ep.scenes[si]!.actors.find((x) => x.character === character)!.spawn;
      if (other) other.spawn = prev;
    }
    lockScene(s, 'actors');
  });
}

/** Arah hadap satu tokoh selama beat ini. undefined = ikut aturan (otomatis / facing scene). */
export function setBeatFacing(ep: AnimEpisode, si: number, bi: number, character: string, to: string | undefined): AnimEpisode {
  return withBeat(ep, si, bi, (b) => {
    const f = { ...(b.facing ?? {}) };
    if (to) f[character] = to;
    else delete f[character];
    if (Object.keys(f).length) b.facing = f;
    else delete b.facing;
    lockBeat(b, 'facing');
  });
}

/** Putar badan satu tokoh selama beat ini (derajat, 0 = kamera, + = kanan layar). undefined = ikut aturan. */
export function setBeatRotate(ep: AnimEpisode, si: number, bi: number, character: string, deg: number | undefined): AnimEpisode {
  return withBeat(ep, si, bi, (b) => {
    const r = { ...(b.rotate ?? {}) };
    if (deg === undefined) delete r[character];
    else r[character] = Math.round(deg);
    if (Object.keys(r).length) b.rotate = r;
    else delete b.rotate;
    lockBeat(b, 'facing');
  });
}

const CHEAT_OUT = 0.5;
const SEAT_TURN = 70;
const deg = (r: number) => (r * 180) / Math.PI;
const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/**
 * Perkiraan sudut badan tokoh di awal beat (derajat), untuk titik awal slider "putar": sama dengan aturan panggung
 * (hadap lawan bicara dicurangi ke kamera, tokoh duduk berputar ≤ 70° dari kursi) memakai titik muncul + geser.
 */
export function bodyYawAt(ep: AnimEpisode, si: number, bi: number, character: string): number {
  try {
    const sc = compileEpisode(ep).scenes[si]!;
    const t = (sc.beats[bi]!.startMs - sc.startMs) / 1000 + 1e-3;
    const actor = sc.actors.find((a) => a.character === character);
    const env = resolveLocation(ep.scenes[si]!.environment, ep.environments);
    if (!actor || !env) return 0;
    const target = [...actor.facings].reverse().find((f) => f.start <= t)?.target ?? 'kamera';
    const spawns = spawnsOf(env);
    const at = (id: string) => {
      const p = ep.scenes[si]!.actors.find((a) => a.character === id);
      const sp = p && spawns[p.spawn];
      return sp ? { x: sp.x + (p.offset?.[0] ?? 0), z: sp.z + (p.offset?.[1] ?? 0), seat: p.pose === 'duduk' ? sp.seat : undefined } : undefined;
    };
    const me = at(character);
    if (!me) return 0;
    const other = typeof target === 'string' && target !== 'kamera' ? at(target) : undefined;
    let y = typeof target === 'number' ? target : other ? deg(Math.atan2(other.x - me.x, other.z - me.z)) * (1 - CHEAT_OUT) : 0;
    if (me.seat) {
      const s = deg(me.seat.yaw);
      y = s + Math.max(-SEAT_TURN, Math.min(SEAT_TURN, wrapDeg(y - s)));
    }
    return Math.round(wrapDeg(y));
  } catch {
    return 0;
  }
}

export function setBeatGestures(ep: AnimEpisode, si: number, bi: number, gestures: BeatGesture[]): AnimEpisode {
  return withBeat(ep, si, bi, (b) => {
    const list = gestures.map((g) => ({ ...g, at: round2(Math.max(0, g.at)) })).sort((x, y) => x.at - y.at);
    if (list.length) b.gestures = list;
    else delete b.gestures;
    lockBeat(b, 'gestures');
  });
}

export function setBeatObjectActions(ep: AnimEpisode, si: number, bi: number, actions: ObjectActionCue[]): AnimEpisode {
  return withBeat(ep, si, bi, (b) => {
    const list = actions.map((action) => ({ ...action, at: round2(Math.max(0, action.at)) }))
      .sort((a, c) => a.at - c.at);
    if (list.length) b.objectActions = list;
    else delete b.objectActions;
    lockBeat(b, 'objectActions');
  });
}

/** Lepas kunci: bagian itu boleh diubah lagi oleh revisi sutradara (isinya tidak diubah). */
export function unlockBeat(ep: AnimEpisode, si: number, bi: number, part: BeatLock): AnimEpisode {
  return withBeat(ep, si, bi, (b) => {
    const rest = (b.locked ?? []).filter((x) => x !== part);
    if (rest.length) b.locked = rest;
    else delete b.locked;
  });
}

export function unlockScene(ep: AnimEpisode, si: number, part: SceneLock): AnimEpisode {
  return withScene(ep, si, (s) => {
    const rest = (s.locked ?? []).filter((x) => x !== part);
    if (rest.length) s.locked = rest;
    else delete s.locked;
  });
}
