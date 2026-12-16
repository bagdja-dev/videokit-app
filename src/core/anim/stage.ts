// Panggung: episode → lokasi + tokoh + kamera → gambar pada waktu t. Kode SAMA untuk pratinjau (main thread,
// <canvas>) dan render (compositor worker, OffscreenCanvas). Keadaan frame hanya bergantung pada t (P4).
import { Color, Matrix4, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { cameraPose, type ActorAnchor } from './camera';
import { createCharacter, HEAD_CENTER_Y, type CharacterRig } from './character/build';
import { createEnvironment, type Environment } from './environment/office';
import { ActorMotion } from './motion/solver';
import { createStyle, type StyleKit } from './style';
import { AnimError, compileEpisode, sceneAt, shotAt, type CompiledEpisode, type CompiledScene } from './timeline';
import type { AnimEpisode } from './types';

export interface StageOptions {
  width: number;
  height: number;
  shadows?: boolean;
}

interface SceneActor { rig: CharacterRig; motion: ActorMotion; anchor: ActorAnchor }
interface StageScene { compiled: CompiledScene; env: Environment; actors: SceneActor[]; anchors: Map<string, ActorAnchor> }

/** Arah hadap: ke lawan bicara tetapi "dicurangi" setengah ke arah kamera agar wajah tetap terlihat. */
const CHEAT_OUT = 0.5;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class AnimStage {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private style: StyleKit | null = null;
  private envs = new Map<string, Environment>();
  private rigs = new Map<string, CharacterRig>();
  private scenes: StageScene[] = [];
  private compiledEp: CompiledEpisode | null = null;
  private aspect: number;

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
  }

  get compiled(): CompiledEpisode {
    if (!this.compiledEp) throw new Error('Episode belum dimuat');
    return this.compiledEp;
  }

  load(ep: AnimEpisode): CompiledEpisode {
    this.clear();
    const compiled = compileEpisode(ep);
    const style = createStyle(ep.style);
    this.style = style;
    const issues: string[] = [];
    for (const sc of compiled.scenes) {
      let env = this.envs.get(sc.environment);
      if (!env) {
        try { env = createEnvironment(sc.environment, style); } catch (e) { issues.push(`scene ${sc.id}: ${(e as Error).message}`); continue; }
        this.envs.set(sc.environment, env);
        env.group.visible = false;
        this.scene.add(env.group);
      }
      const anchors = new Map<string, ActorAnchor>();
      for (const a of sc.actors) {
        const base = env.spawns[a.spawn];
        if (!base) { issues.push(`scene ${sc.id}: titik "${a.spawn}" tidak ada di ${env.id} (${Object.keys(env.spawns).join(', ')})`); continue; }
        let rig = this.rigs.get(a.character);
        if (!rig) {
          rig = createCharacter(ep.characters[a.character]!, style);
          rig.root.visible = false;
          this.rigs.set(a.character, rig);
          this.scene.add(rig.root);
        }
        anchors.set(a.character, { base: base.clone(), height: rig.height, yaw: 0 });
      }
      // Arah hadap setelah semua posisi diketahui.
      for (const a of sc.actors) {
        const me = anchors.get(a.character);
        if (!me) continue;
        const others = sc.actors.filter((o) => o.character !== a.character);
        const facing = a.facing ?? (others.length === 1 ? others[0]!.character : 'kamera');
        const other = facing !== 'kamera' ? anchors.get(facing) : undefined;
        me.yaw = other ? wrap(Math.atan2(other.base.x - me.base.x, other.base.z - me.base.z)) * (1 - CHEAT_OUT) : 0;
      }
      this.scenes.push({ compiled: sc, env, anchors, actors: [] });
    }
    if (issues.length) { this.clear(); throw new AnimError(issues); }

    for (const st of this.scenes) {
      const sc = st.compiled;
      const durationSec = (sc.endMs - sc.startMs) / 1000;
      st.actors = sc.actors.map((a) => {
        const anchor = st.anchors.get(a.character)!;
        const head = (an: ActorAnchor) => an.base.clone().add(new Vector3(0, an.height * HEAD_CENTER_Y, 0));
        const look = (target: string, tSec: number): [number, number] => {
          let p: Vector3;
          if (target === 'kamera') {
            const tMs = sc.startMs + tSec * 1000;
            p = cameraPose(shotAt(sc, tMs), tMs, st.anchors, st.env.wide, this.aspect).position;
          } else {
            const o = st.anchors.get(target);
            if (!o) return [0, 0];
            p = head(o);
          }
          const d = p.sub(head(anchor));
          const yaw = wrap(Math.atan2(d.x, d.z) - anchor.yaw);
          const pitch = Math.atan2(-d.y, Math.hypot(d.x, d.z));
          return [yaw, pitch];
        };
        return { rig: this.rigs.get(a.character)!, anchor, motion: new ActorMotion(a, { fps: compiled.fps, durationSec, raw: ep.debug?.rawMotion, look }) };
      });
    }
    this.compiledEp = compiled;
    return compiled;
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
      const f = a.motion.evaluate(tSec);
      a.rig.apply(f);
      a.rig.root.visible = true;
      rot.makeRotationY(a.anchor.yaw);
      const off = new Vector3(...f.root).applyMatrix4(rot);
      a.rig.root.position.copy(a.anchor.base).add(off);
      a.rig.root.rotation.y = a.anchor.yaw;
    }
    const pose = cameraPose(shotAt(sc, tMs), tMs, st.anchors, st.env.wide, this.aspect);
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
    this.scenes = [];
    this.style?.dispose();
    this.style = null;
    this.compiledEp = null;
  }

  dispose(): void {
    this.clear();
    this.renderer.dispose();
  }
}
