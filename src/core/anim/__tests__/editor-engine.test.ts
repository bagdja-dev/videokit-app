// Mesin untuk editor posisi per beat (AS-D17–AS-D20): arah hadap, geser aktor, penyetelan kamera, kunci edit manual.
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cameraPose, type ActorAnchor } from '../camera';
import { carryAudio } from '../director/run';
import { beatCamera, bodyYawAt, setBeatCamera, setBeatFacing, setBeatGestures, setBeatObjectActions, setBeatRotate, setEpisodeOverlay, setSceneActor, unlockBeat } from '../editor';
import { neutralObjectAnimationPose, OBJECT_TEMPLATE_EXAMPLES } from '../object-template';
import { KIT_VERSION } from '../registry';
import { F1_CHARACTERS } from '../samples/f1-satire';
import { validateEpisode } from '../schema';
import { checkEpisode, compileEpisode } from '../timeline';
import type { AnimEpisode, CameraSpec, SceneSpec } from '../types';
import { NARRATOR } from '../types';

const [A, B, C] = Object.keys(F1_CHARACTERS) as [string, string, string];

/** Scene bertiga di ruang rapat (kasus "HRD Wawancara HRD"). */
function meeting(patch: Partial<SceneSpec> = {}): AnimEpisode {
  return {
    version: 1, kitVersion: KIT_VERSION, meta: { title: 't', fps: 30 }, style: 'toy', characters: F1_CHARACTERS,
    scenes: [{
      id: 's1', environment: 'env_ruang_rapat', camera: { preset: 'wide' },
      actors: [
        { character: A, spawn: 'kepala_meja', pose: 'duduk' },
        { character: B, spawn: 'kiri_1', pose: 'duduk' },
        { character: C, spawn: 'ujung_meja' },
      ],
      beats: [
        { speaker: A, line: 'Satu dua tiga.' },
        { speaker: B, line: 'Empat lima enam.' },
        { speaker: NARRATOR, line: 'Narasi.' },
        { speaker: C, line: 'Tujuh delapan.', facing: { [A]: 'kamera' } },
      ],
      ...patch,
    }],
  };
}

const facingAt = (ep: AnimEpisode, who: string, beat: number) => {
  const sc = compileEpisode(ep).scenes[0]!;
  const t = (sc.beats[beat]!.startMs - sc.startMs) / 1000 + 0.01;
  const f = sc.actors.find((a) => a.character === who)!.facings;
  return [...f].reverse().find((x) => x.start <= t)!.target;
};

describe('arah hadap (AS-D20)', () => {
  it('otomatis: pendengar menghadap pembicara, berganti per beat', () => {
    const ep = meeting();
    expect(facingAt(ep, C, 0)).toBe(A);
    expect(facingAt(ep, C, 1)).toBe(B);
    expect(facingAt(ep, A, 1)).toBe(B);
  });

  it('beat narator tidak mengubah arah; penggantian per beat menang', () => {
    const ep = meeting();
    expect(facingAt(ep, C, 2)).toBe(B);
    expect(facingAt(ep, A, 3)).toBe('kamera');
  });

  it('facing scene membuat arah tetap kecuali diganti per beat', () => {
    const ep = meeting();
    ep.scenes[0]!.actors[2]!.facing = 'kamera';
    expect(facingAt(ep, C, 0)).toBe('kamera');
    expect(facingAt(ep, C, 1)).toBe('kamera');
  });

  it('validasi: facing per beat harus tokoh di scene / kamera, bukan diri sendiri', () => {
    const ep = meeting();
    ep.scenes[0]!.beats[0]!.facing = { [A]: A, [C]: 'char_tidak_ada' };
    expect(() => compileEpisode(ep)).toThrow(/menghadap dirinya sendiri/);
    expect(() => compileEpisode(ep)).toThrow(/char_tidak_ada/);
  });
});

describe('skema editor (aditif)', () => {
  it('menerima penyetelan kamera, offset aktor, facing & locked', () => {
    const ep = meeting({ locked: ['camera'] });
    const sc = ep.scenes[0]!;
    sc.camera = { preset: 'medium', target: A, orbit: 30, tilt: 10, zoom: 1.4, shift: [0.2, -0.1] };
    sc.actors[2]!.offset = [0.3, -0.2];
    sc.beats[0]!.locked = ['camera', 'facing'];
    expect(validateEpisode(ep).ok).toBe(true);
    expect(compileEpisode(ep).scenes[0]!.actors[2]!.offset).toEqual([0.3, -0.2]);
  });

  it('offset diabaikan untuk tokoh duduk; nilai di luar batas ditolak', () => {
    const ep = meeting();
    ep.scenes[0]!.actors[0]!.offset = [0.2, 0];
    expect(compileEpisode(ep).scenes[0]!.actors[0]!.offset).toBeUndefined();
    ep.scenes[0]!.camera = { preset: 'wide', orbit: 120 };
    expect(validateEpisode(ep).ok).toBe(false);
  });
});

describe('penyetelan kamera (AS-D17)', () => {
  const anchors = new Map<string, ActorAnchor>([['x', { base: new Vector3(0, 0, -1), height: 1.06, headY: 0.885, yaw: 0 }]]);
  const pose = (camera: CameraSpec) => cameraPose({ startMs: 0, endMs: 1000, camera }, 0, anchors, { center: new Vector3(), viewHeight: 2 }, 9 / 16);
  const base = pose({ preset: 'medium', target: 'x' });

  it('orbit + memutar ke kanan penonton, zoom > 1 mendekat, tilt + naik', () => {
    expect(pose({ preset: 'medium', target: 'x', orbit: 40 }).position.x).toBeGreaterThan(base.position.x + 0.3);
    const subject = new Vector3(0, 0.6, -1);
    expect(pose({ preset: 'medium', target: 'x', zoom: 1.5 }).position.distanceTo(subject)).toBeLessThan(base.position.distanceTo(subject) - 0.3);
    expect(pose({ preset: 'medium', target: 'x', tilt: 30 }).position.y).toBeGreaterThan(base.position.y + 0.3);
  });

  it('shift menggeser bingkai tanpa mengubah arah pandang', () => {
    const p = pose({ preset: 'medium', target: 'x', shift: [0.3, 0] });
    expect(p.target.x).toBeGreaterThan(base.target.x);
    expect(p.position.clone().sub(p.target).distanceTo(base.position.clone().sub(base.target))).toBeLessThan(1e-9);
  });
});

describe('kunci edit manual (AS-D18)', () => {
  it('revisi sutradara membawa kamera/facing beat & aktor scene yang dikunci', () => {
    const old = meeting({ locked: ['actors'] }).scenes[0]!;
    old.beats[0]!.camera = { preset: 'closeup', target: A, orbit: 25 };
    old.beats[0]!.locked = ['camera'];
    const revised: SceneSpec = {
      ...structuredClone(old), locked: undefined,
      actors: old.actors.map((a) => ({ ...a, spawn: 'tengah' })),
      beats: old.beats.map((b) => ({ ...b, camera: { preset: 'wide' }, locked: undefined })),
    };
    const out = carryAudio(old, revised);
    expect(out.beats[0]!.camera).toEqual({ preset: 'closeup', target: A, orbit: 25 });
    expect(out.beats[1]!.camera).toEqual({ preset: 'wide' });
    expect(out.actors.map((a) => a.spawn)).toEqual(['kepala_meja', 'kiri_1', 'ujung_meja']);
  });
});

describe('operasi editor (core/anim/editor.ts)', () => {
  it('kamera beat: salin dari kamera scene, rapikan nilai netral, kunci; undefined kembali ke scene', () => {
    let ep = meeting();
    const { camera, own } = beatCamera(ep, 0, 1);
    expect(own).toBe(false);
    ep = setBeatCamera(ep, 0, 1, { ...camera, preset: 'closeup', target: B, orbit: 12.4, zoom: 1, shift: [0, 0], motion: 'static' });
    expect(ep.scenes[0]!.beats[1]!.camera).toEqual({ preset: 'closeup', target: B, orbit: 12 });
    expect(ep.scenes[0]!.beats[1]!.locked).toEqual(['camera']);
    ep = setBeatCamera(ep, 0, 1, undefined);
    expect(ep.scenes[0]!.beats[1]!.camera).toBeUndefined();
    expect(validateEpisode(ep).ok).toBe(true);
  });

  it('aktor: pindah ke titik yang terisi = tukar tempat; duduk membuang offset; kunci scene', () => {
    let ep = setSceneActor(meeting(), 0, C, { offset: [0.2, 0] });
    ep = setSceneActor(ep, 0, C, { spawn: 'kiri_1' });
    const actors = ep.scenes[0]!.actors;
    expect(actors.find((a) => a.character === C)!.spawn).toBe('kiri_1');
    expect(actors.find((a) => a.character === B)!.spawn).toBe('ujung_meja');
    ep = setSceneActor(ep, 0, C, { pose: 'duduk' });
    expect(ep.scenes[0]!.actors.find((a) => a.character === C)!.offset).toBeUndefined();
    expect(ep.scenes[0]!.locked).toEqual(['actors']);
  });

  it('overlay global berlaku untuk semua scene dan menimpa overlay lama per-scene', () => {
    const ep = meeting();
    ep.scenes[0]!.overlay = { headline: 'Overlay scene lama' };
    ep.scenes.push({ ...structuredClone(ep.scenes[0]!), id: 's2', overlay: { headline: 'Overlay scene lain' } });
    const global = setEpisodeOverlay(ep, {
      tag: 'KOMEDI', headline: 'Berita hari ini', subtext: 'Masalah kecil jadi besar',
      fontSize: { tag: 42, headline: 76, subtext: 32 }, position: { horizontal: 'right', vertical: 'bottom' },
    });
    expect(compileEpisode(global).scenes.map((s) => s.overlay)).toEqual([
      {
        tag: 'KOMEDI', headline: 'Berita hari ini', subtext: 'Masalah kecil jadi besar',
        fontSize: { tag: 42, headline: 76, subtext: 32 }, position: { horizontal: 'right', vertical: 'bottom' },
      },
      {
        tag: 'KOMEDI', headline: 'Berita hari ini', subtext: 'Masalah kecil jadi besar',
        fontSize: { tag: 42, headline: 76, subtext: 32 }, position: { horizontal: 'right', vertical: 'bottom' },
      },
    ]);
    expect(validateEpisode(global).ok).toBe(true);
    const invalid = structuredClone(global);
    invalid.overlay!.fontSize!.headline = 121;
    expect(validateEpisode(invalid).ok).toBe(false);
    const cleared = setEpisodeOverlay(global, {});
    expect(compileEpisode(cleared).scenes.map((s) => s.overlay)).toEqual([{}, {}]);
  });

  it('putar kepala tersimpan terpisah dari badan dan sudut netral dibersihkan', () => {
    let ep = setSceneActor(meeting(), 0, C, { headRotate: 23.6 });
    expect(ep.scenes[0]!.actors.find((a) => a.character === C)!.headRotate).toBe(24);
    expect(compileEpisode(ep).scenes[0]!.actors.find((a) => a.character === C)!.headRotate).toBe(24);
    expect(ep.scenes[0]!.actors.find((a) => a.character === C)!.rotate).toBeUndefined();
    expect(validateEpisode(ep).ok).toBe(true);
    ep = setSceneActor(ep, 0, C, { headRotate: 0 });
    expect(ep.scenes[0]!.actors.find((a) => a.character === C)!.headRotate).toBeUndefined();
    const invalid = meeting();
    invalid.scenes[0]!.actors[0]!.headRotate = 46;
    expect(validateEpisode(invalid).ok).toBe(false);
  });

  it('facing & gesture per beat + lepas kunci', () => {
    let ep = setBeatFacing(meeting(), 0, 0, C, 'kamera');
    expect(facingAt(ep, C, 0)).toBe('kamera');
    ep = setBeatFacing(ep, 0, 0, C, undefined);
    expect(ep.scenes[0]!.beats[0]!.facing).toBeUndefined();
    ep = setBeatGestures(ep, 0, 0, [{ gesture: 'gst_menunjuk', at: 1.234 }, { gesture: 'gst_mengangguk', at: 0.2 }]);
    expect(ep.scenes[0]!.beats[0]!.gestures!.map((g) => g.at)).toEqual([0.2, 1.23]);
    expect(ep.scenes[0]!.beats[0]!.locked).toEqual(['facing', 'gestures']);
    ep = unlockBeat(ep, 0, 0, 'facing');
    expect(ep.scenes[0]!.beats[0]!.locked).toEqual(['gestures']);
    expect(validateEpisode(ep).ok).toBe(true);
  });

  it('menyimpan action objek per beat, mengurutkan waktunya, dan mengompilasinya untuk rig hewan', () => {
    const ep = meeting();
    ep.characters = structuredClone(ep.characters);
    ep.characters[C] = { ...ep.characters[C]!, objectTemplate: structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing) };
    ep.scenes[0]!.beats[0]!.durationMs = 3000;
    const edited = setBeatObjectActions(ep, 0, 0, [
      { action: 'tail_wag', at: 1.24, actor: C },
      { action: 'walk', at: 0.3, actor: C },
    ]);
    expect(edited.scenes[0]!.beats[0]!.locked).toContain('objectActions');
    expect(edited.scenes[0]!.beats[0]!.objectActions?.map((cue) => 'action' in cue ? cue.action : cue.animationId))
      .toEqual(['walk', 'tail_wag']);
    expect(validateEpisode(edited).ok).toBe(true);
    expect(compileEpisode(edited).scenes[0]!.actors.find((actor) => actor.character === C)?.objectActions).toEqual([
      { action: 'walk', start: 0.3 },
      { action: 'tail_wag', start: 1.24 },
    ]);
  });

  it('menolak object action yang diarahkan ke karakter manusia', () => {
    const ep = meeting();
    ep.scenes[0]!.beats[0]!.objectActions = [{ action: 'walk', at: 0, actor: C }];
    expect(checkEpisode(ep)).toEqual(expect.arrayContaining([expect.stringContaining('bukan template objek beranimasi')]));
    expect(validateEpisode(ep).issues.map((issue) => issue.message)).toEqual(
      expect.arrayContaining([expect.stringContaining('bukan template objek beranimasi')]),
    );
  });

  it('menolak action yang tidak diaktifkan untuk template di Galeri', () => {
    const ep = meeting();
    ep.characters = structuredClone(ep.characters);
    ep.characters[C] = {
      ...ep.characters[C]!,
      objectTemplate: { ...structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing), availableActions: ['walk'] },
    };
    ep.scenes[0]!.beats[0]!.objectActions = [{ action: 'tail_wag', at: 0, actor: C }];
    expect(checkEpisode(ep)).toEqual(expect.arrayContaining([expect.stringContaining('tidak diaktifkan di Galeri')]));
  });

  it('menyimpan pilihan clip Galeri di cue beat dan mengompilasinya untuk render', () => {
    const ep = meeting();
    ep.characters = structuredClone(ep.characters);
    const pose = neutralObjectAnimationPose();
    ep.characters[C] = {
      ...ep.characters[C]!,
      objectTemplate: {
        ...structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing),
        availableActions: [],
        animations: [{
          id: 'jalan_santai',
          name: 'Jalan santai',
          durationSec: 1,
          loop: true,
          keyframes: [{ at: 0, pose }, { at: 1, pose: neutralObjectAnimationPose() }],
        }],
      },
    };
    ep.scenes[0]!.beats[0]!.objectActions = [{ animationId: 'jalan_santai', at: 0.4, actor: C }];
    expect(validateEpisode(ep).ok).toBe(true);
    expect(compileEpisode(ep).scenes[0]!.actors.find((actor) => actor.character === C)?.objectActions).toEqual([
      { animationId: 'jalan_santai', start: 0.4 },
    ]);
  });
});

describe('putar badan manual (pengganti pilihan hadap)', () => {
  it('prioritas: putar beat > putar scene > facing > otomatis', () => {
    let ep = setSceneActor(meeting(), 0, C, { rotate: 45 });
    expect(facingAt(ep, C, 0)).toBe(45);
    expect(facingAt(ep, C, 1)).toBe(45);
    ep = setBeatRotate(ep, 0, 1, C, -30);
    expect(facingAt(ep, C, 1)).toBe(-30);
    expect(facingAt(ep, C, 2)).toBe(45);
    expect(ep.scenes[0]!.beats[1]!.locked).toEqual(['facing']);
    expect(validateEpisode(ep).ok).toBe(true);
  });

  it('sudut otomatis untuk titik awal slider: berdiri menghadap pembicara (dicurangi), duduk dibatasi kursi', () => {
    const ep = meeting();
    // Dimas (ujung_meja 0,0.35) melihat Pak Bowo (kepala_meja 0,-1.75) di belakangnya: ±180° × 0,5 = ±90°.
    expect(Math.abs(bodyYawAt(ep, 0, 0, C))).toBe(90);
    // Mbak Sari duduk di kiri_1 (kursi 60°): menghadap Pak Bowo tetap dalam ±70° dari kursi.
    const sari = bodyYawAt(ep, 0, 0, B);
    expect(sari).toBeGreaterThanOrEqual(-10);
    expect(sari).toBeLessThanOrEqual(130);
    expect(bodyYawAt(setSceneActor(ep, 0, C, { rotate: 20 }), 0, 0, C)).toBe(20);
  });
});
