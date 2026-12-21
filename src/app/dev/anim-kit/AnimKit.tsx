'use client';

// Galeri kit Studio Animasi (execution-plan F1): satu panggung pratinjau + panel pilih. Setiap pilihan menyusun
// episode kecil lalu memutarnya berulang — jalur yang sama dengan render, jadi yang tampak di sini = hasil video.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '@/core/api/client';
import { characterFrom, characterIdFor } from '@/core/anim/cast';
import { CAMERA_MOTION_DESCRIPTIONS, CAMERA_DESCRIPTIONS, KIT_VERSION, registry } from '@/core/anim/registry';
import { F1_CHARACTERS } from '@/core/anim/samples/f1-satire';
import { formatIssues, validateCharacter, validateEpisode } from '@/core/anim/schema';
import { isObjectTemplate } from '@/core/anim/object-template';
import { AnimStage } from '@/core/anim/stage';
import { compileEpisode } from '@/core/anim/timeline';
import type { AnimEpisode, CameraMotion, CameraPreset, CharacterSpec, Expression, StyleId, VoiceSpec } from '@/core/anim/types';
import {
  createAnimDocument, listAnimDocuments, listVoices, updateAnimDocument,
  type AnimDocumentDto, type VoiceListResponseDto,
} from '@/features/anim-studio/api';
import styles from '../anim-lab/anim-lab.module.css';

const PREVIEW = { width: 540, height: 960 };
type Tab = 'tokoh' | 'gerakan' | 'lokasi';
interface SavedCharacter { document: AnimDocumentDto<CharacterSpec>; character: CharacterSpec }
const SCHEMA_VERSION = 1;
const DEFAULT_VC_MODEL = 'onnx/openvoice-v2-vc';
const DEFAULT_TTS_MODEL = 'onnx/supertonic-3-id';
const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

const SECOND: CharacterSpec = F1_CHARACTERS.char_mbak_sari!;

function buildEpisode(tab: Tab, style: StyleId, ch: CharacterSpec, expression: Expression, gesture: string, seated: boolean,
  location: string, preset: CameraPreset, motion: CameraMotion): AnimEpisode {
  const base = { version: 1 as const, kitVersion: KIT_VERSION, meta: { title: 'Galeri', fps: 30 }, style };
  const dur = 3600;
  const silent = (speaker: string, extra: object = {}) => ({ speaker, line: '…', durationMs: dur, visemes: '-'.repeat((dur * 30) / 1000), gapAfterMs: 0, ...extra });
  if (tab === 'lokasi') {
    const loc = registry.locations.find((l) => l.id === location)!;
    const [s1, s2] = loc.spawns;
    const other = ch.id === SECOND.id ? F1_CHARACTERS.char_dimas! : SECOND;
    return {
      ...base, characters: { [ch.id]: ch, [other.id]: other },
      scenes: [{
        id: 'lokasi', environment: location,
        camera: { preset, target: ch.id, from: other.id, motion },
        actors: [
          { character: ch.id, spawn: seated && loc.seats[0] ? loc.seats[0] : s1!, pose: seated && loc.seats[0] ? 'duduk' : 'berdiri', expression },
          { character: other.id, spawn: s2 ?? loc.seats[1]!, pose: s2 ? 'berdiri' : 'duduk' },
        ],
        beats: [silent(ch.id, { gestures: [{ gesture: 'gst_bicara', at: 0.4 }] })],
        padAfterMs: 0,
      }],
    };
  }
  return {
    ...base, characters: { [ch.id]: ch },
    scenes: [{
      id: 'studio', environment: 'env_studio',
      camera: tab === 'tokoh' ? { preset: 'medium', target: ch.id } : { preset: 'wide' },
      actors: [{ character: ch.id, spawn: 'tengah', facing: 'kamera', expression }],
      beats: [silent(ch.id, { lookAt: 'kamera', gestures: tab === 'gerakan' ? [{ gesture, at: 0.4 }] : [] })],
      padAfterMs: 0,
    }],
  };
}

export default function AnimKit() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<AnimStage | null>(null);
  const [tab, setTab] = useState<Tab>('tokoh');
  const [style, setStyle] = useState<StyleId>('toy');
  const [ch, setCh] = useState<CharacterSpec>(F1_CHARACTERS.char_dimas!);
  const [characters, setCharacters] = useState<SavedCharacter[]>([]);
  const [characterDocId, setCharacterDocId] = useState<string | null>(null);
  const [charactersLoading, setCharactersLoading] = useState(true);
  const [characterSaving, setCharacterSaving] = useState(false);
  const [characterError, setCharacterError] = useState<string | null>(null);
  const [characterMessage, setCharacterMessage] = useState<string | null>(null);
  const [voices, setVoices] = useState<VoiceListResponseDto | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [expression, setExpression] = useState<Expression>('netral');
  const [gesture, setGesture] = useState(registry.gestures[0]!.id);
  const [location, setLocation] = useState(registry.locations[0]!.id);
  const [preset, setPreset] = useState<CameraPreset>('wide');
  const [motion, setMotion] = useState<CameraMotion>('static');
  const [seated, setSeated] = useState(false);
  // Turntable: putar tokoh horizontal untuk melihat samping & belakang (kamera tetap).
  const [spin, setSpin] = useState(false);
  const [angle, setAngle] = useState(0);
  const turn = useRef({ spin: false, angle: 0 });
  useEffect(() => { turn.current = { spin, angle }; }, [spin, angle]);

  useEffect(() => {
    let active = true;
    void listAnimDocuments<CharacterSpec>('characters', true)
      .then(({ items }) => {
        if (!active) return;
        const valid: SavedCharacter[] = [];
        const invalid: string[] = [];
        for (const document of items) {
          if (isObjectTemplate(document.doc)) continue;
          const parsed = validateCharacter(document.doc);
          if (!parsed.ok) { invalid.push(document.name); continue; }
          valid.push({ document, character: parsed.value });
        }
        setCharacters(valid);
        if (invalid.length) setCharacterError(`Data karakter tidak valid: ${invalid.join(', ')}`);
      })
      .catch((e: unknown) => { if (active) setCharacterError(`Koleksi karakter gagal dimuat: ${errorText(e)}`); })
      .finally(() => { if (active) setCharactersLoading(false); });
    void listVoices()
      .then((result) => { if (active) setVoices(result); })
      .catch((e: unknown) => { if (active) setVoiceError(`Daftar target suara gagal dimuat: ${errorText(e)}`); });
    return () => { active = false; };
  }, []);

  const episode = useMemo(() => buildEpisode(tab, style, ch, expression, gesture, seated, location, preset, motion),
    [tab, style, ch, expression, gesture, seated, location, preset, motion]);
  const charIssues = useMemo(() => validateCharacter(ch).issues, [ch]);
  // Validasi & durasi dihitung murni; panggung hanya dimuat bila valid.
  const validation = useMemo(() => validateEpisode(episode), [episode]);
  const durationMs = useMemo(() => (validation.ok ? compileEpisode(validation.value).durationMs : 1), [validation]);
  const error = validation.ok ? null : formatIssues(validation.issues);

  useEffect(() => {
    stageRef.current = new AnimStage(canvasRef.current!, PREVIEW);
    return () => { stageRef.current?.dispose(); stageRef.current = null; };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (!validation.ok) return;
    try { stage.load(validation.value); } catch (e) { console.error('Galeri: episode gagal dimuat', e); }
  }, [validation]);

  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      const stage = stageRef.current;
      if (stage) {
        const { spin: auto, angle: deg } = turn.current;
        stage.turntable = auto ? ((performance.now() - t0) / 1000) * 0.9 : (deg * Math.PI) / 180;
        stage.renderAt((performance.now() - t0) % Math.max(1, durationMs));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [episode, durationMs]);

  const set = <K extends keyof CharacterSpec>(k: K, v: CharacterSpec[K]) => setCh((c) => ({ ...c, [k]: v }));
  const startNewCharacter = (template: CharacterSpec = F1_CHARACTERS.char_dimas!) => {
    setCharacterDocId(null);
    setCh(characterFrom(template, 'Tokoh baru', characters.map((x) => x.character.id)));
    setCharacterError(null);
    setCharacterMessage(null);
  };
  const editCharacter = (documentId: string) => {
    const saved = characters.find((x) => x.document.id === documentId);
    if (!saved) return;
    setCharacterDocId(documentId);
    setCh(structuredClone(saved.character));
    setCharacterError(null);
    setCharacterMessage(null);
  };
  const saveCharacter = async () => {
    const name = ch.name.trim();
    if (!name) { setCharacterError('Nama karakter wajib diisi.'); return; }
    const usedIds = characters.filter((x) => x.document.id !== characterDocId).map((x) => x.character.id);
    const candidate: CharacterSpec = {
      ...ch,
      id: characterDocId ? ch.id : characterIdFor(name, usedIds),
      name,
    };
    const parsed = validateCharacter(candidate);
    if (!parsed.ok) { setCharacterError(formatIssues(parsed.issues)); return; }

    setCharacterSaving(true);
    setCharacterError(null);
    setCharacterMessage(null);
    const body = { name, schema_version: SCHEMA_VERSION, kit_version: KIT_VERSION, doc: parsed.value };
    try {
      const saved = characterDocId
        ? await updateAnimDocument('characters', characterDocId, body)
        : await createAnimDocument('characters', body);
      const item: SavedCharacter = { document: saved, character: parsed.value };
      setCharacters((current) => [item, ...current.filter((x) => x.document.id !== saved.id)]);
      setCharacterDocId(saved.id);
      setCh(parsed.value);
      setCharacterMessage(`Karakter “${name}” tersimpan.`);
    } catch (e) {
      setCharacterError(`Karakter gagal disimpan: ${errorText(e)}`);
    } finally {
      setCharacterSaving(false);
    }
  };
  const sel = <T extends string>(label: string, value: T, options: readonly T[], on: (v: T) => void) => (
    <label className={styles.row}><span style={{ minWidth: 96 }}>{label}</span>
      <select value={value} onChange={(e) => on(e.target.value as T)}>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
    </label>
  );
  const color = (label: string, value: string, on: (v: string) => void) => (
    <label className={styles.row}><span style={{ minWidth: 96 }}>{label}</span><input type="color" value={value} onChange={(e) => on(e.target.value)} /></label>
  );
  const setVoiceMode = (mode: string) => {
    if (mode === 'default') { set('voice', undefined); return; }
    if (mode === 'tts') { set('voice', { mode: 'tts', model: DEFAULT_TTS_MODEL, voice: 'F1', speed: 1 }); return; }
    set('voice', { mode: 'vc', model: DEFAULT_VC_MODEL });
  };
  const r = registry.character;

  return (
    <main className="vk-container">
      <h1 className={styles.title}>Galeri Kit Animasi</h1>
      <p className="vk-muted">Kit {KIT_VERSION}: {registry.gestures.length} gerakan · {registry.expressions.length} ekspresi · {registry.locations.length} lokasi · {registry.props.length} props · {registry.sfx.length} SFX · {registry.bgm.length} BGM. Uji episode: <a href="/dev/anim-lab/">/dev/anim-lab/</a>.</p>
      <div className={styles.row}><a className="vk-btn vk-btn-ghost" href="/dev/anim-kit/objek/">Desainer hewan &amp; objek 3D</a></div>

      <div className={styles.grid}>
        <section className={`vk-card ${styles.stage}`}>
          <canvas ref={canvasRef} width={PREVIEW.width} height={PREVIEW.height} className={styles.preview} aria-label="Pratinjau kit" />
          {error && <pre className={styles.log} role="alert">{error}</pre>}
        </section>

        <div className={styles.side}>
          <section className="vk-card">
            <div className={styles.row}>
              <div className={styles.seg} role="tablist" aria-label="Bagian kit">
                {(['tokoh', 'gerakan', 'lokasi'] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? styles.on : ''} onClick={() => setTab(t)}>{t[0]!.toUpperCase() + t.slice(1)}</button>
                ))}
              </div>
              <div className={styles.seg} role="group" aria-label="Gaya">
                <button className={style === 'toy' ? styles.on : ''} onClick={() => setStyle('toy')}>Mainan</button>
                <button className={style === 'flat' ? styles.on : ''} onClick={() => setStyle('flat')}>Flat</button>
              </div>
            </div>
            <div className={styles.row}>
              <span>Mulai dari:</span>
              {Object.values(F1_CHARACTERS).map((c) => <button key={c.id} className="vk-btn vk-btn-ghost" disabled={characterSaving} onClick={() => startNewCharacter(c)}>{c.name}</button>)}
            </div>
            {sel('Ekspresi', expression, registry.expressions, setExpression)}
            {tab !== 'lokasi' && (
              <>
                <div className={styles.row}>
                  <span style={{ minWidth: 96 }}>Putar tokoh</span>
                  <div className={styles.seg} role="group" aria-label="Arah pandang tokoh">
                    {([['Depan', 0], ['Kiri', 90], ['Belakang', 180], ['Kanan', -90]] as const).map(([label, deg]) => (
                      <button key={label} className={!spin && angle === deg ? styles.on : ''} onClick={() => { setSpin(false); setAngle(deg); }}>{label}</button>
                    ))}
                  </div>
                  <label><input type="checkbox" checked={spin} onChange={(e) => setSpin(e.target.checked)} /> Putar otomatis</label>
                </div>
                <label className={styles.row}><span style={{ minWidth: 96 }}>Sudut</span>
                  <input type="range" min={-180} max={180} step={5} value={angle} disabled={spin}
                    onChange={(e) => setAngle(+e.target.value)} aria-label="Sudut putar tokoh" /> {angle}°
                </label>
              </>
            )}
          </section>

          {tab === 'tokoh' && (
            <section className="vk-card">
              <h2 className={styles.h2}>Desainer karakter</h2>
              <p className="vk-muted">Buat karakter di sini, simpan ke koleksi akun, lalu pilih karakter tersimpan untuk mengeditnya. Director Lab hanya memilih atau mengeluarkan karakter dari pemeran.</p>
              <div className={styles.row}>
                <label style={{ flex: 1 }}>Karakter tersimpan
                  <select value={characterDocId ?? ''} disabled={characterSaving} onChange={(e) => e.target.value ? editCharacter(e.target.value) : startNewCharacter()}>
                    <option value="">{charactersLoading ? 'Memuat koleksi…' : 'Karakter baru / template'}</option>
                    {characters.map(({ document }) => <option key={document.id} value={document.id}>{document.name}</option>)}
                  </select>
                </label>
                <button className="vk-btn vk-btn-ghost" disabled={characterSaving} onClick={() => startNewCharacter()}>Karakter baru</button>
              </div>
              {characterError && <pre className={styles.log} role="alert">{characterError}</pre>}
              {characterMessage && <p className="vk-muted" role="status">{characterMessage}</p>}
              <div className={styles.row}>
                <label className={styles.row}><span style={{ minWidth: 96 }}>Nama</span>
                  <input value={ch.name} maxLength={40} onChange={(e) => set('name', e.target.value)} aria-label="Nama karakter" />
                </label>
                <label className={styles.row}><span style={{ minWidth: 96 }}>Sifat</span>
                  <input value={ch.personality ?? ''} maxLength={300} onChange={(e) => set('personality', e.target.value)} aria-label="Sifat karakter" />
                </label>
                <button className="vk-btn" disabled={characterSaving || !ch.name.trim()} onClick={() => void saveCharacter()}>
                  {characterSaving ? 'Menyimpan…' : characterDocId ? 'Simpan perubahan' : 'Simpan karakter'}
                </button>
              </div>
              <p className="vk-muted">Koleksi akun: {characters.length} karakter · batas 50. ID kit: <code>{ch.id}</code></p>
              <div className={styles.row}>
                <span>Mulai karakter baru dari template:</span>
                {Object.values(F1_CHARACTERS).map((c) => <button key={c.id} className="vk-btn vk-btn-ghost" disabled={characterSaving} onClick={() => startNewCharacter(c)}>{c.name}</button>)}
              </div>
              {sel('Badan', ch.body.build, r.builds, (v) => set('body', { ...ch.body, build: v }))}
              <label className={styles.row}><span style={{ minWidth: 96 }}>Tinggi</span>
                <input type="range" min={0.8} max={1.25} step={0.01} value={ch.body.height} onChange={(e) => set('body', { ...ch.body, height: +e.target.value })} /> {ch.body.height.toFixed(2)}
              </label>
              {color('Kulit', ch.body.skin, (v) => set('body', { ...ch.body, skin: v }))}
              {sel('Rambut', ch.head.hair, r.hair, (v) => set('head', { ...ch.head, hair: v }))}
              {color('Warna rambut', ch.head.hairColor, (v) => set('head', { ...ch.head, hairColor: v }))}
              {sel('Kumis/jenggot', ch.head.facialHair ?? 'tidak_ada', r.facialHair, (v) => set('head', { ...ch.head, facialHair: v }))}
              {sel('Atasan', ch.outfit.top, r.tops, (v) => set('outfit', { ...ch.outfit, top: v }))}
              {color('Warna atasan', ch.outfit.topColor, (v) => set('outfit', { ...ch.outfit, topColor: v }))}
              {sel('Bawahan', ch.outfit.bottom ?? 'celana', r.bottoms, (v) => set('outfit', { ...ch.outfit, bottom: v }))}
              {color('Warna bawahan', ch.outfit.bottomColor, (v) => set('outfit', { ...ch.outfit, bottomColor: v }))}
              {sel('Alas kaki', ch.outfit.shoes ?? 'pantofel', r.shoes, (v) => set('outfit', { ...ch.outfit, shoes: v }))}
              <fieldset className={styles.row} style={{ border: 0, padding: 0 }}>
                <legend className="vk-muted">Aksesori (maks 4)</legend>
                {r.accessories.map((a) => (
                  <label key={a}><input type="checkbox" checked={!!ch.accessories?.includes(a)}
                    onChange={(e) => set('accessories', e.target.checked ? [...(ch.accessories ?? []), a] : (ch.accessories ?? []).filter((x) => x !== a))} /> {a}</label>
                ))}
              </fieldset>
              <h3 className={styles.h2}>Suara karakter</h3>
              <p className="vk-muted">Pengaturan suara ikut tersimpan bersama karakter dan dapat diubah kembali di Galeri.</p>
              {voiceError && <p className={styles.log} role="alert">{voiceError}</p>}
              {sel('Mode suara', ch.voice?.mode ?? 'default', ['default', 'vc', 'tts'], setVoiceMode)}
              {ch.voice?.mode === 'vc' && (
                <>
                  <label className={styles.row}><span style={{ minWidth: 96 }}>Model VC</span>
                    <input value={ch.voice.model} maxLength={200} onChange={(e) => set('voice', { ...ch.voice as Extract<VoiceSpec, { mode: 'vc' }>, model: e.target.value })} />
                  </label>
                  <label className={styles.row}><span style={{ minWidth: 96 }}>Target VC</span>
                    <select value={ch.voice.voiceRef ? `own:${ch.voice.voiceRef}` : ch.voice.character ? `lib:${ch.voice.character}` : ''}
                      onChange={(e) => {
                        const value = e.target.value;
                        const lib = voices?.library.find((x) => `lib:${x.name}` === value);
                        const own = voices?.own.find((x) => `own:${x.id}` === value);
                        const current = ch.voice as Extract<VoiceSpec, { mode: 'vc' }>;
                        set('voice', value === ''
                          ? { mode: 'vc', model: current.model, pitch: current.pitch }
                          : lib ? { mode: 'vc', model: lib.model, character: lib.name, pitch: current.pitch }
                            : own ? { mode: 'vc', model: own.model, voiceRef: own.id, pitch: current.pitch } : current);
                      }}>
                      <option value="">Default model voice</option>
                      {voices?.library.map((x) => <option key={x.name} value={`lib:${x.name}`}>{x.label} ({x.source})</option>)}
                      {voices?.own.map((x) => <option key={x.id} value={`own:${x.id}`}>{x.name} (milik akun)</option>)}
                    </select>
                  </label>
                  <label className={styles.row}><span style={{ minWidth: 96 }}>Nada {ch.voice.pitch ?? 0}</span>
                    <input type="range" min={-2} max={2} step={0.5} value={ch.voice.pitch ?? 0}
                      onChange={(e) => set('voice', { ...ch.voice as Extract<VoiceSpec, { mode: 'vc' }>, pitch: +e.target.value || undefined })} />
                  </label>
                </>
              )}
              {ch.voice?.mode === 'tts' && (
                <>
                  <label className={styles.row}><span style={{ minWidth: 96 }}>Model TTS</span>
                    <input value={ch.voice.model} maxLength={200} onChange={(e) => set('voice', { ...ch.voice as Extract<VoiceSpec, { mode: 'tts' }>, model: e.target.value })} />
                  </label>
                  <label className={styles.row}><span style={{ minWidth: 96 }}>Suara</span>
                    <input value={ch.voice.voice ?? ''} maxLength={100} onChange={(e) => set('voice', { ...ch.voice as Extract<VoiceSpec, { mode: 'tts' }>, voice: e.target.value || undefined })} />
                  </label>
                  <label className={styles.row}><span style={{ minWidth: 96 }}>Kecepatan {ch.voice.speed ?? 1}×</span>
                    <input type="range" min={0.5} max={2} step={0.1} value={ch.voice.speed ?? 1}
                      onChange={(e) => set('voice', { ...ch.voice as Extract<VoiceSpec, { mode: 'tts' }>, speed: +e.target.value })} />
                  </label>
                </>
              )}
              {charIssues.length > 0 && <pre className={styles.log} role="alert">{formatIssues(charIssues)}</pre>}
              <details><summary>JSON tokoh</summary><pre className={styles.json}>{JSON.stringify(ch, null, 2)}</pre></details>
            </section>
          )}

          {tab === 'gerakan' && (
            <section className="vk-card">
              <h2 className={styles.h2}>Gerakan ({registry.gestures.length})</h2>
              <ol className={styles.beats}>
                {registry.gestures.map((g) => (
                  <li key={g.id}>
                    <button className={gesture === g.id ? styles.activeBeat : ''} onClick={() => setGesture(g.id)}>
                      <strong>{g.id.replace('gst_', '')}</strong>{g.aim ? ' ↗' : ''}{g.holds ? ' ∞' : ''} — {g.description} <span className="vk-muted">[{g.tags.join(', ')}]</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {tab === 'lokasi' && (
            <section className="vk-card">
              <h2 className={styles.h2}>Lokasi &amp; kamera</h2>
              {sel('Lokasi', location, registry.locations.map((l) => l.id), setLocation)}
              <p className="vk-muted">{registry.locations.find((l) => l.id === location)?.description}</p>
              <label className={styles.row}><input type="checkbox" checked={seated} onChange={(e) => setSeated(e.target.checked)} /> Tokoh utama duduk (bila ada kursi)</label>
              {sel('Kamera', preset, Object.keys(CAMERA_DESCRIPTIONS) as CameraPreset[], setPreset)}
              <p className="vk-muted">{CAMERA_DESCRIPTIONS[preset]}</p>
              {sel('Gerak kamera', motion, Object.keys(CAMERA_MOTION_DESCRIPTIONS) as CameraMotion[], setMotion)}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
