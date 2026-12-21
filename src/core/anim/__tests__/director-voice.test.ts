import { describe, expect, it } from 'vitest';
import { chatPrompt } from '../director/chat-prompt';
import { extractJson } from '../director/json';
import { scriptToText, storyboardMessages, validateScript, type AnimScript } from '../director/prompt';
import { carryAudio, makeStoryboard, MAX_REPAIRS, reviseScene, scriptMismatches, type LlmCall, type LlmRequest } from '../director/run';
import { normalizeLlmScene } from '../director/normalize';
import { nearest, substituteMissing } from '../director/substitute';
import { visemesFromWords } from '../lipsync';
import { F1_CHARACTERS, F1_LINES, f1Episode } from '../samples/f1-satire';
import { validateCharacter, validateEpisode } from '../schema';
import { compileEpisode } from '../timeline';
import { neutralObjectAnimationPose, OBJECT_TEMPLATE_EXAMPLES } from '../object-template';
import type { AnimEpisode, BeatAudio, SceneSpec } from '../types';
import { NARRATOR } from '../types';
import { autoVoiceJobs, beatVoiceLabel, beatVoiceStatus, scriptDistance, voiceJob, voiceKey, voiceSummary, type VoiceDefaults } from '../voice';

const D: VoiceDefaults = {
  narrator: { mode: 'tts', model: 'onnx/supertonic-3-id', voice: 'M2' },
  temp: { mode: 'tts', model: 'onnx/supertonic-3-id', voice: 'F1' },
  vcModel: 'onnx/openvoice-v2-vc',
};

/** Episode F1 tanpa audio sampel (seperti hasil sutradara). */
function bare(): AnimEpisode {
  const ep = f1Episode();
  for (const s of ep.scenes) for (const b of s.beats) delete b.audio;
  return ep;
}

const audio = (over: Partial<BeatAudio> & Pick<BeatAudio, 'line' | 'voiceKey'>): BeatAudio => ({
  source: 'vc', fileId: 'f_vc', durationMs: 1500, hash: 'h', takeFileId: 'f_take', ...over,
});

describe('skema suara', () => {
  const pakBowo = F1_CHARACTERS.char_pak_bowo!;
  it('voice tokoh: vc / tts valid, character + voiceRef bersamaan ditolak', () => {
    expect(validateCharacter({ ...pakBowo, voice: { mode: 'vc', model: 'onnx/openvoice-v2-vc', character: 'bowo-berat' } }).ok).toBe(true);
    expect(validateCharacter({ ...pakBowo, voice: { mode: 'tts', model: 'onnx/supertonic-3-id', voice: 'M3', speed: 1.1 } }).ok).toBe(true);
    expect(validateCharacter({ ...pakBowo, voice: { mode: 'vc', model: 'm', character: 'a', voiceRef: 'b' } }).ok).toBe(false);
    expect(validateCharacter({ ...pakBowo, voice: { mode: 'vc', model: 'm', pitch: 5 } }).ok).toBe(false);
  });

  it('narator & audio objek diterima; string lama tetap diterima', () => {
    const ep = bare();
    ep.narrator = { voice: D.narrator };
    ep.meta.language = 'id';
    ep.scenes[0]!.beats.unshift({ speaker: NARRATOR, line: 'Senin pagi di kantor kelurahan.' });
    ep.scenes[0]!.beats[1]!.audio = audio({ line: ep.scenes[0]!.beats[1]!.line, voiceKey: 'k', words: [{ word: 'Permisi', startMs: 0, endMs: 400 }] });
    expect(validateEpisode(ep).issues).toEqual([]);
    expect(validateEpisode(f1Episode()).ok).toBe(true);
  });

  it('beat narator: lookAt ditolak, gesture tanpa actor ditolak', () => {
    const ep = bare();
    ep.scenes[0]!.beats.unshift({ speaker: NARRATOR, line: 'Senin pagi.', lookAt: 'kamera', gestures: [{ gesture: 'gst_lemas', at: 0 }] });
    const msgs = validateEpisode(ep).issues.map((i) => i.path);
    expect(msgs).toContain('scenes[0].beats[0].lookAt');
    expect(msgs).toContain('scenes[0].beats[0].gestures[0].actor');
  });
});

describe('timeline', () => {
  it('narator tanpa lip-sync tokoh; durasi & input dari audio objek', () => {
    const ep = bare();
    ep.scenes[0]!.beats.unshift({ speaker: NARRATOR, line: 'Senin pagi.', reactions: [{ character: 'char_dimas', at: 0.2, gesture: 'gst_lemas' }] });
    const b1 = ep.scenes[0]!.beats[1]!;
    b1.audio = audio({ line: b1.line, voiceKey: 'k', durationMs: 2000, fileId: 'f_beat1', visemes: 'A'.repeat(60) });
    const c = compileEpisode(ep);
    const s0 = c.scenes[0]!;
    expect(s0.beats[0]!.visemes).toBe('');
    expect(s0.actors.every((a) => a.speech.length === s0.beats.slice(1).filter((b) => b.speaker === a.character).length)).toBe(true);
    expect(s0.beats[1]!.speechEndMs - s0.beats[1]!.startMs).toBe(2000);
    expect(c.voice.map((v) => v.input)).toEqual(['f_beat1']);
  });
});

describe('status & pekerjaan suara', () => {
  const ep = bare();
  ep.characters = { ...ep.characters, char_dimas: { ...ep.characters.char_dimas!, voice: { mode: 'vc', model: D.vcModel, character: 'dimas-muda' } } };
  const b = ep.scenes[0]!.beats[0]!; // char_dimas
  const vcKey = voiceKey(ep.characters.char_dimas!.voice!);

  it('belum ada → rekam, atau suara sementara bila diizinkan', () => {
    expect(beatVoiceStatus(ep, b, D)).toBe('none');
    expect(voiceJob(ep, b, D)).toMatchObject({ kind: 'record' });
    expect(voiceJob(ep, b, D, { allowTemp: true })).toMatchObject({ kind: 'speech', source: 'temp', voice: D.temp });
  });

  it('rekaman terbaru → tidak ada pekerjaan; ganti target → konversi ulang tanpa rekam', () => {
    const recorded = { ...b, audio: audio({ line: b.line, voiceKey: vcKey }) };
    expect(beatVoiceStatus(ep, recorded, D)).toBe('recorded');
    expect(voiceJob(ep, recorded, D)).toBeNull();
    const ep2 = structuredClone(ep);
    ep2.characters.char_dimas!.voice = { mode: 'vc', model: D.vcModel, character: 'dimas-serak' };
    expect(beatVoiceStatus(ep2, recorded, D)).toBe('stale');
    expect(voiceJob(ep2, recorded, D)).toMatchObject({ kind: 'convert', takeFileId: 'f_take' });
  });

  it('kalimat berubah → usang, rekaman tidak bisa dipakai → rekam ulang', () => {
    const changed = { ...b, line: 'Kalimat baru.', audio: audio({ line: b.line, voiceKey: vcKey }) };
    expect(beatVoiceStatus(ep, changed, D)).toBe('stale');
    expect(voiceJob(ep, changed, D)).toMatchObject({ kind: 'record' });
  });

  it('suara sementara tetap "temp" sampai kalimat berubah', () => {
    const temp = { ...b, audio: audio({ source: 'temp', line: b.line, voiceKey: voiceKey(D.temp), takeFileId: undefined }) };
    expect(beatVoiceStatus(ep, temp, D)).toBe('temp');
    expect(voiceJob(ep, temp, D, { allowTemp: true })).toMatchObject({ kind: 'record' });
  });

  it('narator → TTS narator; ringkasan & daftar pekerjaan otomatis', () => {
    const e = structuredClone(ep);
    e.scenes[0]!.beats.unshift({ speaker: NARRATOR, line: 'Senin pagi.' });
    expect(voiceJob(e, e.scenes[0]!.beats[0]!, D)).toMatchObject({ kind: 'speech', source: 'tts', voice: D.narrator });
    const jobs = autoVoiceJobs(e, D);
    expect(jobs).toHaveLength(F1_LINES.length + 1);
    expect(jobs.filter((j) => j.job.kind === 'speech' && j.job.source === 'tts')).toHaveLength(1);
    expect(voiceSummary(e, D).none).toBe(F1_LINES.length + 1);
  });

  it('cek naskah STT', () => {
    expect(scriptDistance('Saya lagi rapat. Besok saja.', 'saya lagi rapat besok saja')).toBe(0);
    expect(scriptDistance('Saya lagi rapat. Besok saja.', 'saya sedang rapat besok saja')).toBeCloseTo(0.2);
    expect(scriptDistance('Saya lagi rapat.', 'ini rekaman lain sama sekali')).toBe(1);
  });
});

describe('lip-sync per kata', () => {
  it('mulut tertutup di luar rentang kata, vokal kata di rentangnya', () => {
    const v = visemesFromWords([{ word: 'Lho', startMs: 0, endMs: 300 }, { word: 'ini', startMs: 1000, endMs: 1300 }], 1500, 30);
    expect(v).toHaveLength(45);
    expect(v.slice(0, 8)).toMatch(/^O+-?$/);
    expect(v.slice(10, 30)).toBe('-'.repeat(20));
    expect(v.slice(30, 38)).toMatch(/^I+-?$/);
  });
  it('dengan energi: hanya frame bersuara yang terbuka', () => {
    const open = Array.from({ length: 30 }, (_, f) => f % 2 === 0);
    const v = visemesFromWords([{ word: 'apa', startMs: 0, endMs: 1000 }], 1000, 30, open);
    expect(v[1]).toBe('-');
    expect(v[0]).toBe('A');
  });
});

describe('JSON & aset tidak ada', () => {
  it('extractJson membuka pagar kode dan kalimat pembuka', () => {
    expect(extractJson('Berikut:\n```json\n{"a":1}\n```')).toEqual({ ok: true, value: { a: 1 } });
    expect(extractJson('{"a":')).toMatchObject({ ok: false });
    expect(extractJson('tidak ada')).toMatchObject({ ok: false });
  });

  it('nearest memakai tag & deskripsi', () => {
    expect(nearest('gst_menyodorkan_kertas', [{ id: 'gst_menyodorkan', description: 'menyodorkan berkas' }, { id: 'gst_lemas' }])).toBe('gst_menyodorkan');
    expect(nearest('zzz', [{ id: 'gst_lemas' }])).toBeNull();
  });

  it('substituteMissing mengganti id & membuang data sistem', () => {
    const ep = f1Episode();
    const b = ep.scenes[0]!.beats[0]!;
    b.gestures = [{ gesture: 'gst_menyodorkan_kertas', at: 0 }];
    b.expression = 'senyum_tipis' as never;
    b.sfx = [{ id: 'sfx_tidak_ada_sama_sekali_qqq', at: 0 }];
    ep.scenes[1]!.environment = 'env_ruang_pejabat_mewah';
    const { episode, missing } = substituteMissing(ep);
    const nb = episode.scenes[0]!.beats[0]!;
    expect(nb.audio).toBeUndefined();
    expect(nb.gestures?.[0]?.gesture).toBe('gst_menyodorkan');
    expect(nb.expression).toBeDefined();
    expect(episode.scenes[1]!.environment).toBe('env_ruang_pejabat');
    expect(missing.map((m) => m.kind).sort()).toEqual(expect.arrayContaining(['environment', 'expression', 'gesture']));
    expect(validateEpisode(episode).ok).toBe(true);
  });
});

describe('putaran sutradara', () => {
  const script: AnimScript = { title: 'Legalisir 5 Menit', lines: F1_LINES.map((l) => ({ speaker: l.speaker, line: l.text })) };
  const settings = { style: 'toy' as const, language: 'id' };
  const scenesOf = () => bare().scenes;

  function fake(replies: unknown[]): { call: LlmCall; seen: LlmRequest[] } {
    const seen: LlmRequest[] = [];
    let i = 0;
    return {
      seen,
      call: async (req) => {
        seen.push(req);
        const r = replies[Math.min(i++, replies.length - 1)];
        return { content: typeof r === 'string' ? r : JSON.stringify(r), model: 'fake/llm', totalTokens: 100 };
      },
    };
  }

  it('naskah: validasi speaker', () => {
    expect(validateScript(script, F1_CHARACTERS).ok).toBe(true);
    expect(validateScript({ ...script, lines: [...script.lines, { speaker: 'char_hantu', line: 'Boo' }] }, F1_CHARACTERS).ok).toBe(false);
    expect(scriptToText(script, F1_CHARACTERS).split('\n')[0]).toBe('Dimas : Permisi, Mbak. Mau legalisir ijazah.');
  });

  it('prompt storyboard menyertakan daftar action Galeri per pemeran objek', () => {
    const pose = neutralObjectAnimationPose();
    const cat = {
      ...F1_CHARACTERS.char_dimas!,
      id: 'object_cat',
      name: 'Mimi',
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
    const messages = storyboardMessages({ script, cast: { object_cat: cat } });
    expect(messages.map((message) => message.content).join('\n')).toContain('gerakan Galeri: jalan_santai (Jalan santai)');
  });

  it('storyboard valid langsung → tanpa perbaikan', async () => {
    const { call, seen } = fake([{ scenes: scenesOf(), bgm: { id: 'bgm_jenaka' } }]);
    const r = await makeStoryboard(call, { script, cast: F1_CHARACTERS, settings });
    expect(r.ok).toBe(true);
    expect(r.repairs).toBe(0);
    expect(seen[0]!.role).toBe('director');
    expect(seen[0]!.response_format).toEqual({ type: 'json_object' });
    if (r.ok) expect(r.value.meta).toMatchObject({ title: 'Legalisir 5 Menit', language: 'id', fps: 30 });
  });

  it('galat dikirim balik lalu diperbaiki', async () => {
    const broken = scenesOf();
    broken[0]!.actors[0]!.spawn = 'titik_ngawur';
    const { call, seen } = fake([{ scenes: broken }, { scenes: scenesOf() }]);
    const r = await makeStoryboard(call, { script, cast: F1_CHARACTERS, settings });
    expect(r.ok).toBe(true);
    expect(r.repairs).toBe(1);
    expect(r.tokens).toBe(200);
    const repair = seen[1]!.messages.at(-1)!.content;
    expect(repair).toContain('scenes[0].actors[0].spawn');
    expect(seen[1]!.messages.at(-2)!.role).toBe('assistant');
  });

  it(`tetap gagal setelah ${MAX_REPAIRS}× perbaikan → galat ke pengguna`, async () => {
    const { call, seen } = fake(['bukan json']);
    const r = await makeStoryboard(call, { script, cast: F1_CHARACTERS, settings });
    expect(r.ok).toBe(false);
    expect(seen).toHaveLength(MAX_REPAIRS + 1);
    if (!r.ok) expect(r.issues[0]!.message).toContain('JSON');
  });

  it('kalimat beat harus sama dengan naskah', () => {
    const s = scenesOf();
    s[0]!.beats[0]!.line = 'Kalimat karangan sendiri.';
    expect(scriptMismatches(script, s)[0]!.message).toContain('baris naskah ke-1');
  });

  it('revisi scene: suara kalimat yang sama & scene lain tetap', async () => {
    const ep = bare();
    ep.scenes.forEach((s) => s.beats.forEach((b) => { b.audio = audio({ line: b.line, voiceKey: 'k', fileId: `f_${b.line.length}` }); }));
    const revised: SceneSpec = structuredClone(ep.scenes[0]!);
    for (const b of revised.beats) delete b.audio;
    revised.beats[1]!.line = 'Kalimat yang diganti.';
    revised.camera = { preset: 'top_down' };
    const { call } = fake([{ scene: revised }]);
    const r = await reviseScene(call, { episode: ep, sceneIndex: 0, instruction: 'lebih dramatis' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s0 = r.value.scenes[0]!;
    expect(s0.camera.preset).toBe('top_down');
    expect(s0.beats[0]!.audio).toEqual(ep.scenes[0]!.beats[0]!.audio);
    expect(s0.beats[1]!.audio).toBeUndefined();
    expect(r.value.scenes[1]).toEqual(ep.scenes[1]);
  });

  it('carryAudio memasangkan beat berdasarkan speaker + kalimat', () => {
    const old = bare().scenes[0]!;
    old.beats[0]!.audio = 'x';
    const next = { ...old, beats: [...old.beats].reverse().map((b) => ({ ...b, audio: undefined })) };
    expect(carryAudio(old, next).beats.at(-1)!.audio).toBe('x');
  });
});

describe('normalizeLlmScene', () => {
  it('null opsional dihapus, teks jadi objek, item:null dipertahankan', () => {
    const scene = {
      id: 's1', environment: 'kantor', camera: 'wide', overlay: null,
      actors: [
        { character: 'a', spawn: 'p1', holding: null, facing: null },
        { character: 'b', spawn: 'p2', holding: 'laptop' },
        { character: 'c', spawn: 'p3', holding: { R: null, L: '' } },
      ],
      beats: [
        { speaker: 'a', line: 'Halo', camera: null, items: [{ at: 0, hand: 'R', item: null, actor: null }] },
        { speaker: 'b', line: 'Hai', camera: 'close_up' },
        { speaker: 'b', line: 'Yo', camera: { preset: 'wide', target: null } },
      ],
    };
    normalizeLlmScene(scene);
    expect(scene.camera).toEqual({ preset: 'wide' });
    expect('overlay' in scene).toBe(false);
    expect(scene.actors[0]).toEqual({ character: 'a', spawn: 'p1' });
    expect(scene.actors[1]!.holding).toEqual({ R: 'laptop' });
    expect('holding' in scene.actors[2]!).toBe(false);
    expect('camera' in scene.beats[0]!).toBe(false);
    expect(scene.beats[0]!.items).toEqual([{ at: 0, hand: 'R', item: null }]);
    expect(scene.beats[1]!.camera).toEqual({ preset: 'close_up' });
    expect(scene.beats[2]!.camera).toEqual({ preset: 'wide' });
  });
});

describe('chatPrompt (mode manual)', () => {
  it('putaran pertama: satu teks berlabel, tanpa prompt perbaikan', () => {
    const p = chatPrompt([{ role: 'system', content: 'Kamu sutradara.' }, { role: 'user', content: 'Buat storyboard.' }]);
    expect(p.full).toContain('### INSTRUKSI\nKamu sutradara.');
    expect(p.full).toContain('### PERMINTAAN\nBuat storyboard.');
    expect(p.full).toMatch(/HANYA dengan satu objek JSON/);
    expect(p.followUp).toBeNull();
  });

  it('putaran perbaikan: followUp = pesan perbaikan terakhir saja', () => {
    const p = chatPrompt([
      { role: 'system', content: 'S' }, { role: 'user', content: 'U' },
      { role: 'assistant', content: '{"x":1}' }, { role: 'user', content: 'JSON di atas tidak valid: ...' },
    ]);
    expect(p.followUp).toMatch(/^JSON di atas tidak valid/);
    expect(p.followUp).not.toContain('### INSTRUKSI');
    expect(p.full).toContain('### JAWABANMU SEBELUMNYA\n{"x":1}');
  });
});

describe('voice over suara asli', () => {
  it('rekaman asli tetap terbaru walau suara tokoh diganti; usang hanya bila kalimat berubah', () => {
    const ep = f1Episode();
    const b = ep.scenes[0]!.beats[0]!;
    b.audio = { source: 'asli', fileId: 'f', takeFileId: 'f', durationMs: 1000, hash: 'take:f', line: b.line, voiceKey: 'asli' };
    expect(beatVoiceStatus(ep, b, D)).toBe('recorded');
    expect(beatVoiceLabel('recorded', b)).toBe('Suara asli');
    ep.characters[b.speaker] = { ...ep.characters[b.speaker]!, voice: { mode: 'tts', model: 'onnx/x', voice: 'M1' } };
    expect(beatVoiceStatus(ep, b, D)).toBe('recorded');
    expect(voiceJob(ep, b, D, { allowTemp: true })).toBeNull();
    expect(beatVoiceStatus(ep, { ...b, line: 'Kalimat lain.' }, D)).toBe('stale');
    expect(validateEpisode(ep).ok).toBe(true);
  });
});
