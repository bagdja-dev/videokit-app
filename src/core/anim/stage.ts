// Panggung: episode → lokasi + tokoh + kamera → gambar pada waktu t. Kode SAMA untuk pratinjau (main thread,
// <canvas>) dan render (compositor worker, OffscreenCanvas). Keadaan frame hanya bergantung pada t (P4).
import { Color, Matrix4, type Object3D, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { cameraPose, type ActorAnchor } from './camera';
import { createCharacter, HEAD_CENTER_Y, HIP_PIVOT_Y, type CharacterRig } from './character/build';
import { createEnvironment, resolveLocation, type Environment } from './environment/build';
import { buildProp } from './environment/props';
import { Locomotion, type Place } from './motion/locomotion';
import { ActorMotion, LOOK_BODY, LOOK_MAX_YAW } from './motion/solver';
import { ObjectTemplateRig } from './object-template-rig';
import { createStyle, type StyleKit } from './style';
import { compileEpisode, itemAt, sceneAt, shotAt, type CompiledActor, type CompiledEpisode, type CompiledObjectAction, type CompiledScene } from './timeline';
import type { AnimEpisode } from './types';

export interface StageOptions {
  width: number;
  height: number;
  shadows?: boolean;
}

type ActorRig = CharacterRig | ObjectTemplateRig;
interface SceneActor { rig: ActorRig; motion?: ActorMotion; loco: Locomotion; compiled: CompiledActor }
interface StageScene { compiled: CompiledScene; env: Environment; actors: SceneActor[] }

/** Arah hadap: ke lawan bicara tetapi "dicurangi" setengah ke arah kamera agar wajah tetap terlihat. */
const CHEAT_OUT = 0.5;
/** Tokoh duduk boleh berputar di kursi sejauh ini dari arah kursi (radian). */
const SEAT_TURN = (70 * Math.PI) / 180;
/** Lama berbalik badan saat arah hadap berganti (detik). */
const TURN_SEC = 0.4;
/** Pangkal paha di atas dudukan (m). */
const SEAT_CLEARANCE = 0.035;
/** Barang yang diputar agar memanjang searah tangan (kertas, map, dst). */
const ALONG_HAND = new Set(['kertas', 'map', 'pulpen']);

const smoothstep = (u: number) => u * u * (3 - 2 * u);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a: number, b: number, u: number) => a + wrap(b - a) * u;

function objectActionAt(actions: CompiledObjectAction[], tSec: number): CompiledObjectAction {
  let active: CompiledObjectAction = { action: 'idle', start: 0 };
  for (const action of actions) {
    if (action.start > tSec) break;
    active = action;
  }
  return 'action' in active && active.action === 'jump' && tSec - active.start >= 0.9
    ? { action: 'idle', start: active.start + 0.9 }
    : active;
}

export class AnimStage {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private style: StyleKit | null = null;
  private envs = new Map<string, Environment>();
  private rigs = new Map<string, ActorRig>();
  /** Barang per tokoh: kunci `${tangan}:${barang}`. */
  private items = new Map<string, Map<string, Object3D>>();
  private scenes: StageScene[] = [];
  private compiledEp: CompiledEpisode | null = null;
  private aspect: number;
  private anchorCache: { scene: number; t: number; map: Map<string, ActorAnchor> } | null = null;
  /** Putaran tambahan tokoh (radian) untuk turntable galeri; kamera tidak ikut berputar. Hanya untuk pratinjau. */
  turntable = 0;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, opts: StageOptions) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = opts.shadows ?? true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.aspect = opts.width / opts.height;
    this.camera = new PerspectiveCamera(30, this.aspect, 0.05, 30);
    this.setSize(opts.width, opts.height);
  }

  setSize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.aspect = width / height;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.anchorCache = null;
  }

  get compiled(): CompiledEpisode {
    if (!this.compiledEp) throw new Error('Episode belum dimuat');
    return this.compiledEp;
  }

  load(ep: AnimEpisode): CompiledEpisode {
    this.clear();
    const compiled = compileEpisode(ep); // termasuk cek rujukan lokasi & titik
    const style = createStyle(ep.style);
    this.style = style;
    for (const sc of compiled.scenes) {
      let env = this.envs.get(sc.environment);
      if (!env) {
        env = createEnvironment(resolveLocation(sc.environment, ep.environments)!, style);
        this.envs.set(sc.environment, env);
        env.group.visible = false;
        this.scene.add(env.group);
      }
      const places: Record<string, Place> = {};
      for (const [name, sp] of Object.entries(env.spawns)) places[name] = { x: sp.position.x, z: sp.position.z, seat: sp.seat };
      const st: StageScene = { compiled: sc, env, actors: [] };
      const durationSec = (sc.endMs - sc.startMs) / 1000;
      for (const a of sc.actors) {
        const rig = this.rigFor(a.character, ep, style);
        if (!(rig instanceof ObjectTemplateRig)) this.prepareItems(a, rig, style);
        const own = a.offset && places[a.spawn]
          ? { ...places, [a.spawn]: { ...places[a.spawn]!, x: places[a.spawn]!.x + a.offset[0], z: places[a.spawn]!.z + a.offset[1] } }
          : places;
        const loco = new Locomotion(a.spawn, a.pose, a.moves, own);
        const look = (target: string, tSec: number): [number, number] => this.lookFrom(st, a.character, target, tSec);
        const motion = rig instanceof ObjectTemplateRig
          ? undefined
          : new ActorMotion(a, { fps: compiled.fps, durationSec, raw: ep.debug?.rawMotion, look, loco });
        st.actors.push({ rig, ...(motion ? { motion } : {}), loco, compiled: a });
      }
      this.scenes.push(st);
    }
    this.compiledEp = compiled;
    return compiled;
  }

  private rigFor(id: string, ep: AnimEpisode, style: StyleKit): ActorRig {
    let rig = this.rigs.get(id);
    if (!rig) {
      const character = ep.characters[id]!;
      rig = character.objectTemplate
        ? new ObjectTemplateRig(character.objectTemplate, style)
        : createCharacter(character, style);
      rig.root.visible = false;
      this.rigs.set(id, rig);
      this.scene.add(rig.root);
      this.items.set(id, new Map());
    }
    return rig;
  }

  private prepareItems(a: CompiledActor, rig: CharacterRig, style: StyleKit): void {
    const map = this.items.get(a.character)!;
    for (const it of a.items) {
      if (!it.item) continue;
      const key = `${it.hand}:${it.item}`;
      if (map.has(key)) continue;
      const obj = buildProp(it.item, style);
      if (ALONG_HAND.has(it.item)) obj.rotation.x = Math.PI / 2;
      obj.visible = false;
      rig.sockets[it.hand].add(obj);
      map.set(key, obj);
    }
  }

  /** Posisi, tinggi kepala & arah hadap semua tokoh scene pada tSec (cache per waktu). */
  private anchorsAt(st: StageScene, tSec: number): Map<string, ActorAnchor> {
    const c = this.anchorCache;
    if (c && c.scene === st.compiled.index && c.t === tSec) return c.map;
    const pos = new Map(st.actors.map((a) => [a.compiled.character, a.loco.at(tSec)]));
    const map = new Map<string, ActorAnchor>();
    for (const a of st.actors) {
      const me = pos.get(a.compiled.character)!;
      // Arah hadap: dari arah sebelumnya ke arah baru selama TURN_SEC (fungsi murni dari t).
      const yawTo = (target: string | number): number => {
        // Angka = putar manual (derajat), tanpa "cheat out".
        const other = typeof target === 'string' && target !== 'kamera' ? pos.get(target) : undefined;
        let y = typeof target === 'number' ? wrap((target * Math.PI) / 180)
          : other ? wrap(Math.atan2(other.x - me.x, other.z - me.z)) * (1 - CHEAT_OUT) : 0;
        // Duduk: berputar di kursi, tidak membelakangi meja.
        if (me.seat) y = me.seat.yaw + Math.max(-SEAT_TURN, Math.min(SEAT_TURN, wrap(y - me.seat.yaw)));
        return y;
      };
      const f = a.compiled.facings;
      let i = 0;
      while (i + 1 < f.length && f[i + 1]!.start <= tSec) i++;
      let yaw = yawTo(f[i]!.target);
      const since = tSec - f[i]!.start;
      if (i > 0 && since < TURN_SEC) yaw = lerpAngle(yawTo(f[i - 1]!.target), yaw, smoothstep(since / TURN_SEC));
      if (me.seat && me.sit > 0 && me.sit < 1) yaw = lerpAngle(me.seat.yaw, yaw, me.sit);
      const h = a.loco.heading(tSec);
      if (h > 0) yaw = lerpAngle(yaw, a.loco.travelYawAt(tSec), h);
      const scale = a.rig instanceof ObjectTemplateRig ? 1 : a.rig.scale;
      const drop = me.seat ? (HIP_PIVOT_Y * scale - (me.seat.height + SEAT_CLEARANCE)) * me.sit : 0;
      map.set(a.compiled.character, {
        base: new Vector3(me.x, -drop, me.z),
        height: a.rig.height,
        headY: (a.rig instanceof ObjectTemplateRig ? a.rig.headY : a.rig.height * HEAD_CENTER_Y) - drop,
        yaw,
      });
    }
    // Arah wajah: badan + toleh kepala ke sasaran pandang (sama dengan solver), untuk kamera closeup.
    for (const a of st.actors) {
      const me = map.get(a.compiled.character)!;
      let target = 'kamera';
      for (const l of a.compiled.look) { if (l.start <= tSec) target = l.target; else break; }
      const o = target !== 'kamera' ? map.get(target) : undefined;
      // Sasaran kamera ≈ depan panggung (+z); posisi kamera sebenarnya bergantung pada anchor ini sendiri.
      const want = o ? Math.atan2(o.base.x - me.base.x, o.base.z - me.base.z) : 0;
      const rel = Math.max(-LOOK_MAX_YAW, Math.min(LOOK_MAX_YAW, wrap(want - me.yaw)));
      me.faceYaw = me.yaw + rel * LOOK_BODY;
    }
    this.anchorCache = { scene: st.compiled.index, t: tSec, map };
    return map;
  }

  private lookFrom(st: StageScene, from: string, target: string, tSec: number): [number, number] {
    const anchors = this.anchorsAt(st, tSec);
    const me = anchors.get(from);
    if (!me) return [0, 0];
    let p: Vector3;
    if (target === 'kamera') {
      const tMs = st.compiled.startMs + tSec * 1000;
      p = cameraPose(shotAt(st.compiled, tMs), tMs, anchors, st.env.wide, this.aspect).position;
    } else {
      const o = anchors.get(target);
      if (!o) return [0, 0];
      p = new Vector3(o.base.x, o.headY, o.base.z);
    }
    const d = p.sub(new Vector3(me.base.x, me.headY, me.base.z));
    return [wrap(Math.atan2(d.x, d.z) - me.yaw), Math.atan2(-d.y, Math.hypot(d.x, d.z))];
  }

  /** Gambar frame pada tMs (waktu episode). */
  renderAt(tMs: number): void {
    const ep = this.compiledEp;
    if (!ep) return;
    const sc = sceneAt(ep, tMs);
    const st = this.scenes[sc.index]!;
    for (const env of this.envs.values()) env.group.visible = env === st.env;
    for (const rig of this.rigs.values()) rig.root.visible = false;
    this.scene.background = new Color(st.env.background);
    const tSec = (tMs - sc.startMs) / 1000;
    const rot = new Matrix4();
    for (const a of st.actors) {
      // Solver membulatkan ke grid 1/240 dtk; posisi & kamera memakai waktu yang sama.
      const anchor = this.anchorsAt(st, Math.max(0, Math.round(tSec * 240)) / 240).get(a.compiled.character)!;
      if (a.rig instanceof ObjectTemplateRig) {
        const cue = objectActionAt(a.compiled.objectActions, tSec);
        a.rig.root.visible = true;
        if ('animationId' in cue) {
          a.rig.applyAnimation(cue.animationId, tSec, cue.start);
          a.rig.root.position.set(anchor.base.x, anchor.base.y + a.rig.floorOffset, anchor.base.z);
        } else {
          const movement = a.loco.at(tSec);
          const action = cue.action === 'idle' && movement.walk > 0 ? 'walk' : cue.action;
          const jump = a.rig.applyAction(action, tSec, cue.start);
          a.rig.root.position.set(anchor.base.x, anchor.base.y + a.rig.floorOffset + jump, anchor.base.z);
        }
        a.rig.root.rotation.y = anchor.yaw + this.turntable;
        continue;
      }
      const f = a.motion!.evaluate(tSec);
      a.rig.apply(f);
      a.rig.root.visible = true;
      rot.makeRotationY(anchor.yaw);
      const off = new Vector3(...f.root).applyMatrix4(rot);
      a.rig.root.position.copy(anchor.base).add(off);
      a.rig.root.rotation.y = anchor.yaw + this.turntable;
      const items = this.items.get(a.compiled.character)!;
      for (const obj of items.values()) obj.visible = false;
      for (const hand of ['R', 'L'] as const) {
        const it = itemAt(a.compiled, hand, tSec);
        if (it) items.get(`${hand}:${it}`)!.visible = true;
      }
    }
    const anchors = this.anchorsAt(st, Math.max(0, Math.round(tSec * 240)) / 240);
    const pose = cameraPose(shotAt(sc, tMs), tMs, anchors, st.env.wide, this.aspect);
    this.camera.fov = pose.fov;
    this.camera.position.copy(pose.position);
    this.camera.lookAt(pose.target);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  private clear(): void {
    for (const r of this.rigs.values()) { this.scene.remove(r.root); r.dispose(); }
    for (const e of this.envs.values()) { this.scene.remove(e.group); e.dispose(); }
    this.rigs.clear();
    this.envs.clear();
    this.items.clear();
    this.scenes = [];
    this.style?.dispose();
    this.style = null;
    this.compiledEp = null;
    this.anchorCache = null;
  }

  dispose(): void {
    this.clear();
    this.renderer.dispose();
  }
}
