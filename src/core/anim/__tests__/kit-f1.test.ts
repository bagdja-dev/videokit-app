import { describe, expect, it } from 'vitest';
import { BGM, SFX } from '../audio/library';
import { episodeAudio } from '../audio/tracks';
import { LOCATIONS, PROPS, resolveLocation, spawnsOf } from '../environment/catalog';
import { createEnvironment } from '../environment/build';
import { buildProp } from '../environment/props';
import { GESTURES, POSES, poseById } from '../motion/library';
import { clampPose, poseViolations } from '../motion/limits';
import { Locomotion } from '../motion/locomotion';
import { ActorMotion, buildTracks } from '../motion/solver';
import { KIT_VERSION, registry, registryForPrompt } from '../registry';
import { formatIssues, validateEpisode, validatePose } from '../schema';
import { f1Episode } from '../samples/f1-satire';
import { sampleEpisode } from '../samples/f0-office';
import { createStyle } from '../style';
import { compileEpisode, itemAt } from '../timeline';
import type { AnimEpisode } from '../types';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('library & batas sendi', () => {
  it('±30 gesture, semua key merujuk pose yang ada, semua pose dalam batas sendi', () => {
    expect(GESTURES.length).toBeGreaterThanOrEqual(30);
    for (const g of GESTURES) for (const k of g.keys) expect(poseById.has(k.pose), `${g.id} → ${k.pose}`).toBe(true);
    for (const p of POSES) expect(poseViolations(p.joints), p.id).toEqual([]);
  });

  it('id unik', () => {
    expect(new Set(POSES.map((p) => p.id)).size).toBe(POSES.length);
    expect(new Set(GESTURES.map((g) => g.id)).size).toBe(GESTURES.length);
    expect(new Set(PROPS.map((p) => p.id)).size).toBe(PROPS.length);
  });

  it('clampPose & validatePose menolak siku tertekuk ke belakang', () => {
    const bad = { id: 'pose_aneh', description: 'siku terbalik', joints: { lowerArmL: [0.9, 0, 0] as const } };
    const r = validatePose(bad);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]!.message).toMatch(/lowerArmL\.x = 0\.90 \(batas -2\.50\.\.0\.05\)/);
    expect(clampPose(bad.joints).lowerArmL![0]).toBeCloseTo(0.05);
    expect(validatePose({ ...bad, joints: { lowerArmL: [-1, 0, 0] } }).ok).toBe(true);
  });
});

describe('lokasi & props', () => {
  it('semua prop punya builder & semua lokasi bawaan terbangun', () => {
    const s = createStyle('flat');
    for (const p of PROPS) expect(() => buildProp(p.id, s), p.id).not.toThrow();
    for (const l of LOCATIONS) {
      const env = createEnvironment(l, s);
      expect(Object.keys(env.spawns).length).toBeGreaterThanOrEqual(3);
      env.dispose();
    }
    s.dispose();
  });

  it('4 lokasi satire + kursi jadi titik duduk; alias F0 tetap jalan', () => {
    for (const id of ['env_ruang_pejabat', 'env_ruang_rapat', 'env_area_kubikel', 'env_loket_pelayanan']) expect(resolveLocation(id), id).toBeDefined();
    const sp = spawnsOf(resolveLocation('env_ruang_pejabat')!);
    expect(sp.kursi_pejabat?.seat).toBeDefined();
    expect(sp.belakang_meja?.seat).toBeUndefined();
    expect(resolveLocation('env_kantor_malam')?.id).toBe('env_ruang_pejabat');
  });
});

describe('registry', () => {
  it('ringkasan prompt memuat semua id & tetap ringkas', () => {
    const txt = registryForPrompt();
    expect(txt).toContain(`KIT ${KIT_VERSION}`);
    for (const g of GESTURES) expect(txt).toContain(g.id);
    for (const l of LOCATIONS) expect(txt).toContain(l.id);
    for (const a of [...SFX, ...BGM]) expect(txt).toContain(a.id);
    expect(txt.length).toBeLessThan(12000); // ±3 rb token
    expect(registry.character.hair.length).toBeGreaterThanOrEqual(8);
    expect(registry.character.accessories.length).toBeGreaterThanOrEqual(6);
    expect(registry.expressions.length).toBe(10);
  });
});

describe('validator episode (pesan untuk AI)', () => {
  it('episode F0 & F1 valid', () => {
    expect(validateEpisode(sampleEpisode('toy')).issues).toEqual([]);
    expect(validateEpisode(f1Episode('toy')).issues).toEqual([]);
  });

  it('id gesture salah → path tepat + daftar pilihan', () => {
    const ep = clone(f1Episode()) as unknown as { scenes: { beats: { gestures?: { gesture: string }[] }[] }[] };
    ep.scenes[0]!.beats[0]!.gestures![0]!.gesture = 'gst_salto';
    const r = validateEpisode(ep);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues[0]!.path).toBe('scenes[0].beats[0].gestures[0].gesture');
      expect(r.issues[0]!.message).toContain('gst_menunjuk');
    }
  });

  it('titik & kursi salah → pesan menyebut pilihan yang ada', () => {
    const ep = clone(f1Episode());
    ep.scenes[1]!.beats[0]!.moves![0]!.to = 'atap';
    ep.scenes[0]!.actors[1]!.pose = 'duduk'; // samping_loket bukan kursi
    const r = validateEpisode(ep);
    expect(r.ok).toBe(false);
    const text = formatIssues(r.issues);
    expect(text).toContain('scenes[1].beats[0].moves[0].to: titik "atap" tidak ada di env_ruang_pejabat (pilihan:');
    expect(text).toContain('kursi_pejabat');
    expect(text).toContain('scenes[0].actors[1].pose: titik "samping_loket" bukan kursi');
  });

  it('kunci tak dikenal, warna & rentang salah ditolak', () => {
    const ep = clone(f1Episode()) as unknown as Record<string, unknown> & AnimEpisode;
    (ep.scenes[0]!.beats[0] as unknown as Record<string, unknown>).gesture_id = 'x';
    ep.characters.char_dimas!.body.skin = 'coklat';
    ep.meta.fps = 120;
    const r = validateEpisode(ep);
    expect(r.ok).toBe(false);
    const text = formatIssues(r.issues);
    expect(text).toContain('kunci tidak dikenal: gesture_id');
    expect(text).toContain('characters.char_dimas.body.skin: warna harus hex');
    expect(text).toContain('meta.fps: maksimal 60');
  });
});

describe('timeline F1', () => {
  it('SFX waktu absolut, barang di tangan berganti, BGM ikut', () => {
    const c = compileEpisode(f1Episode());
    expect(c.scenes.length).toBe(3);
    expect(c.durationMs).toBeGreaterThan(20000);
    expect(c.bgm?.id).toBe('bgm_jenaka');
    const kertas = c.sfx.find((x) => x.id === 'sfx_kertas')!;
    expect(kertas.startMs).toBe(c.scenes[0]!.beats[0]!.startMs + 500);
    const dimas = c.scenes[0]!.actors.find((a) => a.character === 'char_dimas')!;
    const sari = c.scenes[0]!.actors.find((a) => a.character === 'char_mbak_sari')!;
    expect(itemAt(dimas, 'R', 0)).toBe('map');
    expect(itemAt(dimas, 'R', 1.5)).toBe(null);
    expect(itemAt(sari, 'R', 1.5)).toBe('map');
    expect(dimas.gestures[0]!.target).toBe('char_mbak_sari'); // default: lawan bicara
  });

  it('offsetMs menggeser awal beat tanpa mengubah durasi', () => {
    const ep = clone(f1Episode());
    const base = compileEpisode(ep).scenes[0]!.beats[1]!;
    ep.scenes[0]!.beats[1]!.offsetMs = 400;
    const moved = compileEpisode(ep).scenes[0]!.beats[1]!;
    expect(moved.startMs - base.startMs).toBe(400);
    expect(moved.speechEndMs - moved.startMs).toBe(base.speechEndMs - base.startMs);
  });

  it('jalur audio episode: SFX + BGM ducking', () => {
    const a = episodeAudio(compileEpisode(f1Episode()));
    expect(a.tracks.find((t) => t.role === 'background')).toMatchObject({ input: 'bgm_jenaka', loop: true, ducking: { level: expect.any(Number) } });
    expect(a.tracks.filter((t) => t.input.startsWith('sfx_')).length).toBeGreaterThan(4);
    expect(new Set(a.inputs)).toEqual(new Set(a.tracks.map((t) => t.input)));
  });
});

describe('locomotion', () => {
  const places = { a: { x: 0, z: 0 }, b: { x: 1.5, z: 0 }, kursi: { x: 1.5, z: -1, seat: { height: 0.24, yaw: 0 } } };

  it('berjalan sampai tujuan, fase naik sesuai jarak, lalu duduk di kursi', () => {
    const loco = new Locomotion('a', 'berdiri', [{ start: 1, to: 'b' }, { start: 2, to: 'kursi' }], places);
    expect(loco.at(0.5)).toMatchObject({ x: 0, z: 0, walk: 0, sit: 0 });
    const mid = loco.at(2);
    expect(mid.x).toBeGreaterThan(0.5);
    expect(mid.walk).toBeGreaterThan(0.5);
    const end = loco.busyUntil;
    expect(loco.at(end + 0.1)).toMatchObject({ x: 1.5, z: -1, sit: 1, walk: 0 });
    // fase monoton naik selama berjalan
    let prev = -1;
    for (let t = 1.05; t < 2.9; t += 0.1) { const p = loco.at(t).phase; expect(p).toBeGreaterThanOrEqual(prev); prev = p; }
  });

  it('dari duduk: berdiri dulu sebelum berjalan', () => {
    const loco = new Locomotion('kursi', 'duduk', [{ start: 0.5, to: 'a' }], places);
    expect(loco.at(0.2).sit).toBe(1);
    expect(loco.at(0.8).sit).toBeGreaterThan(0);
    expect(loco.at(0.8).walk).toBe(0);
    expect(loco.at(1.6).walk).toBeGreaterThan(0);
  });

  it('solver: tokoh duduk memakai kaki pose duduk & gerak root gesture dimatikan', () => {
    const loco = new Locomotion('kursi', 'duduk', [], places);
    const actor = { character: 'x', spawn: 'kursi', pose: 'duduk' as const, gestures: [{ gesture: 'gst_kaget_mundur', start: 0.2 }], objectActions: [], expressions: [{ at: 0, expression: 'netral' as const }], speech: [], look: [], moves: [], items: [], facings: [{ start: 0, target: 'kamera' }] };
    const m = new ActorMotion(actor, { fps: 30, durationSec: 3, look: () => [0, 0], loco });
    const f = m.evaluate(2.5);
    expect(f.joints.upperLegL[0]).toBeLessThan(-1.0);
    expect(f.joints.lowerLegL[0]).toBeGreaterThan(1.0);
    expect(Math.abs(f.root[2])).toBeLessThan(1e-6);
    expect(buildTracks(actor.gestures, undefined, () => 1).root.length).toBe(2);
  });

  it('solver: putar kepala mengubah yaw kepala tanpa memutar badan', () => {
    const actor = {
      character: 'x', spawn: 'a', pose: 'berdiri' as const, headRotate: 30,
      gestures: [], objectActions: [], expressions: [{ at: 0, expression: 'netral' as const }],
      speech: [], look: [], moves: [], items: [], facings: [{ start: 0, target: 'kamera' }],
    };
    const frame = new ActorMotion(actor, { fps: 30, durationSec: 1, raw: true, look: () => [0, 0] }).evaluate(0);
    expect(frame.joints.head[1]).toBeCloseTo(Math.PI / 6);
    expect(frame.joints.chest[1]).toBe(0);
  });

  it('solver: mata mengikuti kepala manual dan tidak terdorong ke sisi mata', () => {
    const actor = {
      character: 'x', spawn: 'a', pose: 'berdiri' as const,
      gestures: [], objectActions: [], expressions: [{ at: 0, expression: 'netral' as const }],
      speech: [], look: [], moves: [], items: [], facings: [{ start: 0, target: 'kamera' }],
    };
    const look = () => [0.55, 0] as [number, number];
    const normal = new ActorMotion(actor, { fps: 30, durationSec: 1, look }).evaluate(0.5);
    const turned = new ActorMotion({ ...actor, headRotate: 30 }, { fps: 30, durationSec: 1, look }).evaluate(0.5);
    expect(normal.gaze[0]).toBeGreaterThan(0);
    expect(turned.gaze[0]).toBe(0);
  });

  it('bidik: menunjuk ke target di kiri memutar lengan kanan ke kiri', () => {
    const actor = { character: 'x', spawn: 'a', pose: 'berdiri' as const, gestures: [{ gesture: 'gst_menunjuk', start: 0.1, target: 'y' }], objectActions: [], expressions: [{ at: 0, expression: 'netral' as const }], speech: [], look: [], moves: [], items: [], facings: [{ start: 0, target: 'kamera' }] };
    const left = new ActorMotion(actor, { fps: 30, durationSec: 2, raw: true, look: () => [0.6, 0] }).evaluate(0.8);
    const right = new ActorMotion(actor, { fps: 30, durationSec: 2, raw: true, look: () => [-0.6, 0] }).evaluate(0.8);
    expect(left.joints.upperArmR[2]).toBeGreaterThan(right.joints.upperArmR[2] + 0.3);
  });
});
