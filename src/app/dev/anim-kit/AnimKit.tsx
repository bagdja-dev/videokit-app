'use client';

// Galeri kit Studio Animasi (execution-plan F1): satu panggung pratinjau + panel pilih. Setiap pilihan menyusun
// episode kecil lalu memutarnya berulang — jalur yang sama dengan render, jadi yang tampak di sini = hasil video.
import { useEffect, useMemo, useRef, useState } from 'react';
import { CAMERA_MOTION_DESCRIPTIONS, CAMERA_DESCRIPTIONS, KIT_VERSION, registry } from '@/core/anim/registry';
import { F1_CHARACTERS } from '@/core/anim/samples/f1-satire';
import { formatIssues, validateCharacter, validateEpisode } from '@/core/anim/schema';
import { AnimStage } from '@/core/anim/stage';
import { compileEpisode } from '@/core/anim/timeline';
import type { AnimEpisode, CameraMotion, CameraPreset, CharacterSpec, Expression, StyleId } from '@/core/anim/types';
import styles from '../anim-lab/anim-lab.module.css';

const PREVIEW = { width: 540, height: 960 };
type Tab = 'tokoh' | 'gerakan' | 'lokasi';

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
  const sel = <T extends string>(label: string, value: T, options: readonly T[], on: (v: T) => void) => (
    <label className={styles.row}><span style={{ minWidth: 96 }}>{label}</span>
      <select value={value} onChange={(e) => on(e.target.value as T)}>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
    </label>
  );
  const color = (label: string, value: string, on: (v: string) => void) => (
    <label className={styles.row}><span style={{ minWidth: 96 }}>{label}</span><input type="color" value={value} onChange={(e) => on(e.target.value)} /></label>
  );
  const r = registry.character;

  return (
    <main className="vk-container">
      <h1 className={styles.title}>Galeri Kit Animasi</h1>
      <p className="vk-muted">Kit {KIT_VERSION}: {registry.gestures.length} gerakan · {registry.expressions.length} ekspresi · {registry.locations.length} lokasi · {registry.props.length} props · {registry.sfx.length} SFX · {registry.bgm.length} BGM. Uji episode: <a href="/dev/anim-lab/">/dev/anim-lab/</a>.</p>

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
              {Object.values(F1_CHARACTERS).map((c) => <button key={c.id} className="vk-btn vk-btn-ghost" onClick={() => setCh(c)}>{c.name}</button>)}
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
              <h2 className={styles.h2}>Generator tokoh</h2>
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
