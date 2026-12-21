'use client';

// Lab sutradara AI — Studio Animasi F2c (plan/videokit/animation-studio/execution-plan.md): ide → naskah →
// storyboard JSON (validasi + perbaikan ≤ 2×) → suara sementara (AS-D16) → rekam beat (act as character) → VC →
// pratinjau → revisi scene → render MP4. Tanpa UI editor; juga untuk uji pilihan model LLM (AS-D7).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '@/core/api/client';
import { chatPrompt } from '@/core/anim/director/chat-prompt';
import { type AnimScript, scriptToText } from '@/core/anim/director/prompt';
import { assembleEpisode, type DirectorResult, type LlmCall, type LlmReply, type LlmRequest, makeStoryboard, reviseScene, writeScript } from '@/core/anim/director/run';
import type { MissingAsset } from '@/core/anim/director/substitute';
import { estimateSpeechMs } from '@/core/anim/lipsync';
import { KIT_VERSION } from '@/core/anim/registry';
import { F1_CHARACTERS } from '@/core/anim/samples/f1-satire';
import { formatIssues, type Issue, validateCharacter, validateEpisode } from '@/core/anim/schema';
import {
  OVERLAY_ALIGNMENTS, OVERLAY_FONT_SIZE_DEFAULTS, OVERLAY_POSITION_DEFAULTS, OVERLAY_VERTICAL_POSITIONS,
  type AnimEpisode, type BeatAudio, type BeatSpec, type CharacterSpec, type OverlayAlignment,
  type OverlayVerticalPosition, type StyleId, type TtsVoiceSpec,
} from '@/core/anim/types';
import { NARRATOR } from '@/core/anim/types';
import {
  autoVoiceJobs, beatVoiceLabel, beatVoiceStatus, speakerVoice, VOICE_STATUS_LABEL, voiceJob, voiceSummary, type BeatVoiceStatus, type VoiceDefaults,
} from '@/core/anim/voice';
import { isObjectTemplate, validateObjectTemplate, type ObjectTemplate } from '@/core/anim/object-template';
import {
  animLlm, animLlmModels, animUsage, createAnimDocument, deleteAnimDocument, listAnimDocuments, getAnimDocument, updateAnimDocument,
  type AnimLlmModelsResponseDto, type AnimUsageResponseDto,
} from '@/features/anim-studio/api';
import {
  ANIM_OUTPUT_FORMATS, ANIM_OUTPUT_PRESETS, useAnimPreview, type AnimOutputPreset, type RenderResult,
} from '@/features/anim-studio/preview';
import { directorDownloadFilename } from '@/features/anim-studio/download-name';
import { acceptSpoken, recordBeat, runVoiceJob, type ScriptCheck } from '@/features/anim-studio/voice-runner';
import { beatCamera, setBeatCamera, setEpisodeOverlay } from '@/core/anim/editor';
import { castUsage, dropCharacter, MAX_CAST, objectCastId, objectCharacterFromTemplate, putCharacter, removeBlocker } from '@/core/anim/cast';
import BeatAudioButton from '@/features/anim-studio/BeatAudioButton';
import BeatInspector, { type InspectorTab } from '@/features/anim-studio/BeatInspector';
import BeatRecorder from './BeatRecorder';
import styles from './anim-director.module.css';

const SETTINGS_KEY = 'vk.animDirector.settings';
/** Draf kerja terakhir (episode, naskah, pemeran) di browser: refresh halaman tidak menghapus pekerjaan. */
const DRAFT_KEY = 'vk.animDirector.draft';

interface LabDraft {
  episode: AnimEpisode | null;
  script: AnimScript | null;
  cast: Record<string, CharacterSpec>;
  episodeId: string | null;
  idea: string;
  at: string;
}

interface SavedEpisode { id: string; name: string; updatedAt: string }
interface SavedCharacter { documentId: string; character: CharacterSpec }
interface SavedObjectTemplate { documentId: string; name: string; template: ObjectTemplate }
const SCHEMA_VERSION = 1;

interface LabSettings {
  style: StyleId;
  outputPreset: AnimOutputPreset;
  language: string;
  defaults: VoiceDefaults;
  /** Paksa model LLM (uji AS-D7); kosong = model per peran di videokit-api. */
  model: string;
  /** api = lewat videokit-api; manual = prompt disalin ke chat web, jawabannya ditempel balik. */
  llmMode: 'api' | 'manual';
}

const DEFAULT_SETTINGS: LabSettings = {
  style: 'toy',
  outputPreset: '9x16',
  language: 'id',
  defaults: {
    narrator: { mode: 'tts', model: 'onnx/supertonic-3-id', voice: 'M2', speed: 1 },
    temp: { mode: 'tts', model: 'onnx/supertonic-3-id', voice: 'F1', speed: 1 },
    vcModel: 'onnx/openvoice-v2-vc',
  },
  model: '',
  llmMode: 'api',
};

function loadSettings(): LabSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LabSettings>;
    const outputPreset = ANIM_OUTPUT_FORMATS.includes(parsed.outputPreset as AnimOutputPreset)
      ? parsed.outputPreset as AnimOutputPreset
      : DEFAULT_SETTINGS.outputPreset;
    return { ...DEFAULT_SETTINGS, ...parsed, outputPreset };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, '0')}`;

const llmCall: LlmCall = async (req) => {
  const r = await animLlm({
    role: req.role, task: req.task, messages: req.messages, response_format: req.response_format,
    ...(req.model ? { model: req.model } : {}), ...(req.episodeId ? { episode_id: req.episodeId } : {}),
  });
  return { content: r.content, model: r.model, logId: r.log_id, totalTokens: r.usage.total_tokens };
};

interface RunInfo { task: string; model: string; ok: boolean; repairs: number; tokens: number; ms: number; issues: Issue[]; missing: MissingAsset[] }
const runInfo = <T,>(task: string, r: DirectorResult<T>, ms: number): RunInfo => ({
  task, model: r.attempts.at(-1)?.model ?? '-', ok: r.ok, repairs: r.repairs, tokens: r.tokens, ms, issues: r.ok ? [] : r.issues, missing: r.missing,
});

interface BeatRef { scene: number; beat: number }
/** Permintaan LLM yang menunggu jawaban ditempel (mode manual). */
interface ManualRequest { req: LlmRequest; round: number }
const MANUAL_MODEL = 'manual (chat web)';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
interface ModelTrial { model: string; info?: RunInfo; episode?: AnimEpisode; error?: string }

export default function DirectorLab() {
  const [settings, setSettings] = useState<LabSettings>(DEFAULT_SETTINGS);
  const [cast, setCast] = useState<Record<string, CharacterSpec>>(() => structuredClone(F1_CHARACTERS));
  const [idea, setIdea] = useState('Dimas mau mengurus surat pindah di kelurahan, tapi setiap petugas menyuruhnya ke meja lain.');
  const [targetSeconds, setTargetSeconds] = useState(40);
  const [castNote, setCastNote] = useState<{ id: string; text: string } | null>(null);
  const [characterCatalog, setCharacterCatalog] = useState<SavedCharacter[]>([]);
  const [objectCatalog, setObjectCatalog] = useState<SavedObjectTemplate[]>([]);
  const [characterCatalogLoading, setCharacterCatalogLoading] = useState(true);
  const [selectedCharacterDocument, setSelectedCharacterDocument] = useState('');
  const [selectedObjectDocument, setSelectedObjectDocument] = useState('');
  const [characterCatalogError, setCharacterCatalogError] = useState<string | null>(null);
  const [script, setScript] = useState<AnimScript | null>(null);
  const [episode, setEpisode] = useState<AnimEpisode | null>(null);
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedEpisode[]>([]);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [importIssues, setImportIssues] = useState<Issue[] | null>(null);
  const draftReady = useRef(false);
  const [lastRun, setLastRun] = useState<RunInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [models, setModels] = useState<AnimLlmModelsResponseDto | null>(null);
  const [usage, setUsage] = useState<AnimUsageResponseDto | null>(null);
  const [checks, setChecks] = useState<Record<string, ScriptCheck>>({});
  const [reviseIdx, setReviseIdx] = useState(0);
  const [instruction, setInstruction] = useState('');
  const [proposal, setProposal] = useState<{ episode: AnimEpisode; scene: number } | null>(null);
  const [trialModels, setTrialModels] = useState<string[]>([]);
  const [trials, setTrials] = useState<ModelTrial[]>([]);
  const [result, setResult] = useState<RenderResult | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [manual, setManual] = useState<ManualRequest | null>(null);
  const [manualAnswer, setManualAnswer] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [inspect, setInspect] = useState<BeatRef | null>(null);
  const [inspectTab, setInspectTab] = useState<InspectorTab>('suara');
  const drag = useRef<{ x: number; y: number; dx: number; dy: number; zoom: number; raf: number } | null>(null);
  const manualRef = useRef<HTMLDivElement>(null);
  const manualWait = useRef<{ resolve: (r: LlmReply) => void; reject: (e: Error) => void } | null>(null);
  const say = useCallback((m: string) => setLog((l) => [...l.slice(-40), `${new Date().toLocaleTimeString()} ${m}`]), []);

  const preview = useAnimPreview(episode, say, settings.outputPreset);
  const d = settings.defaults;

  // Pengaturan disimpan per perangkat (model & suara bawaan dipilih dari App, bukan ditanam di kode).
  useEffect(() => { setSettings(loadSettings()); }, []);
  useEffect(() => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* penyimpanan tidak tersedia */ } }, [settings]);

  // Draf: dipulihkan sekali saat halaman dibuka, lalu disimpan (ditunda 800 ms) setiap ada perubahan.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      const dr = raw ? (JSON.parse(raw) as LabDraft) : null;
      if (dr?.episode || dr?.script) {
        setEpisode(dr.episode); setScript(dr.script); setCast(dr.cast); setEpisodeId(dr.episodeId); setIdea(dr.idea);
        say(`Draf terakhir dipulihkan (${new Date(dr.at).toLocaleString('id-ID')})`);
      }
    } catch { /* draf rusak: abaikan */ }
    draftReady.current = true;
  }, [say]);
  useEffect(() => {
    if (!draftReady.current) return;
    const id = setTimeout(() => {
      try {
        const dr: LabDraft = { episode, script, cast, episodeId, idea, at: new Date().toISOString() };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(dr));
      } catch { /* penyimpanan penuh / tidak tersedia */ }
    }, 800);
    return () => clearTimeout(id);
  }, [episode, script, cast, episodeId, idea]);

  const refreshSaved = useCallback(() => {
    listAnimDocuments<AnimEpisode>('episodes')
      .then((r) => { setSaved(r.items.map((i) => ({ id: i.id, name: i.name, updatedAt: i.updated_at }))); setSavedError(null); })
      .catch((e: unknown) => setSavedError(errText(e)));
  }, []);

  const refreshCharacterCatalog = useCallback(() => {
    setCharacterCatalogLoading(true);
    setCharacterCatalogError(null);
    listAnimDocuments<unknown>('characters', true)
      .then(({ items }) => {
        const valid: SavedCharacter[] = [];
        const objects: SavedObjectTemplate[] = [];
        const invalid: string[] = [];
        for (const item of items) {
          if (isObjectTemplate(item.doc)) {
            const parsedObject = validateObjectTemplate(item.doc);
            if (parsedObject.ok) objects.push({ documentId: item.id, name: item.name, template: parsedObject.value });
            else invalid.push(item.name);
            continue;
          }
          const parsed = validateCharacter(item.doc);
          if (!parsed.ok) { invalid.push(item.name); continue; }
          valid.push({ documentId: item.id, character: parsed.value });
        }
        setCharacterCatalog(valid);
        setObjectCatalog(objects);
        setCharacterCatalogError(invalid.length ? `Data Galeri tidak valid: ${invalid.join(', ')}` : null);
      })
      .catch((e: unknown) => setCharacterCatalogError(`Koleksi karakter gagal dimuat: ${errText(e)}`))
      .finally(() => setCharacterCatalogLoading(false));
  }, []);

  const refreshUsage = useCallback(() => { animUsage().then(setUsage).catch(() => undefined); }, []);
  useEffect(() => {
    animLlmModels().then(setModels).catch((e: unknown) => say(`Daftar model LLM: ${errText(e)}`));
    refreshSaved();
    refreshCharacterCatalog();
    refreshUsage();
  }, [say, refreshUsage, refreshSaved, refreshCharacterCatalog]);

  const task = useCallback(async <T,>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(label);
    try {
      return await fn();
    } catch (e) {
      say(`${label} gagal: ${errText(e)}`);
      return undefined;
    } finally {
      setBusy(null);
      refreshUsage();
    }
  }, [say, refreshUsage]);

  const speakerName = useCallback((id: string) => (id === NARRATOR ? 'Narator' : cast[id]?.name ?? id), [cast]);

  // ── Suara ────────────────────────────────────────────────────────────────────────────────────────────────

  /** Pasang audio ke beat bila kalimatnya masih sama (pekerjaan async bisa selesai setelah episode berubah). */
  const setBeatAudio = useCallback((ref: BeatRef, line: string, audio: BeatAudio | undefined, patch?: Partial<BeatSpec>) => {
    setEpisode((ep) => {
      const b = ep?.scenes[ref.scene]?.beats[ref.beat];
      if (!ep || !b || b.line !== line) return ep;
      const next = structuredClone(ep);
      const nb = next.scenes[ref.scene]!.beats[ref.beat]!;
      if (audio) nb.audio = audio; else delete nb.audio;
      if (patch) Object.assign(nb, patch);
      return next;
    });
  }, []);

  const runAutoVoices = useCallback(async (ep: AnimEpisode) => {
    const jobs = autoVoiceJobs(ep, d);
    if (!jobs.length) { say('Semua beat sudah punya suara terbaru'); return; }
    await task(`Suara otomatis (${jobs.length} beat)`, async () => {
      let done = 0;
      for (const j of jobs) {
        const b = ep.scenes[j.scene]!.beats[j.beat]!;
        try {
          const audio = await runVoiceJob(j.job, b, ep.meta.fps);
          setBeatAudio(j, b.line, audio);
          done++;
        } catch (e) {
          say(`Beat ${j.scene + 1}.${j.beat + 1}: ${errText(e)}`);
        }
      }
      say(`Suara otomatis: ${done}/${jobs.length} beat`);
    });
  }, [d, say, setBeatAudio, task]);

  const redoBeat = useCallback(async (ref: BeatRef) => {
    if (!episode) return;
    const b = episode.scenes[ref.scene]!.beats[ref.beat]!;
    const job = voiceJob(episode, b, d, { allowTemp: true });
    if (!job) { say('Suara beat ini sudah terbaru'); return; }
    if (job.kind === 'record') { setInspect(ref); setInspectTab('suara'); return; }
    const audio = await task('Buat suara beat', () => runVoiceJob(job, b, episode.meta.fps));
    if (audio) setBeatAudio(ref, b.line, audio);
  }, [episode, d, say, task, setBeatAudio]);

  /** convert = false: voice over suara asli (rekaman/unggahan dipakai apa adanya). */
  /** Buang suara asli beat: kembali ke TTS (narator/tokoh tts) atau suara sementara (tokoh vc). */
  const dropOriginal = useCallback(async (ref: BeatRef) => {
    if (!episode) return;
    const b = episode.scenes[ref.scene]!.beats[ref.beat]!;
    const bare: BeatSpec = { ...b };
    delete bare.audio;
    const job = voiceJob(episode, bare, d, { allowTemp: true });
    if (!job || job.kind === 'record') { setBeatAudio(ref, b.line, undefined); return; }
    const audio = await task('Kembali ke suara bawaan', () => runVoiceJob(job, bare, episode.meta.fps));
    if (audio) setBeatAudio(ref, b.line, audio);
  }, [episode, d, task, setBeatAudio]);

  const saveTake = useCallback(async (ref: BeatRef, wav: ArrayBuffer, convert: boolean) => {
    if (!episode) return;
    const b = episode.scenes[ref.scene]!.beats[ref.beat]!;
    const v = speakerVoice(episode, b.speaker, d);
    if (convert && v.mode !== 'vc') return;
    const voice = convert && v.mode === 'vc' ? v : null;
    const r = await task(voice ? 'Konversi rekaman' : 'Simpan suara asli', () => recordBeat(wav, b, voice, { fps: episode.meta.fps, language: episode.meta.language }));
    if (!r) return;
    setBeatAudio(ref, b.line, r.audio);
    setChecks((c) => ({ ...c, [`${ref.scene}.${ref.beat}`]: r.check }));
    // Perekam tetap terbuka: hasil konversi bisa langsung didengar dan dibandingkan dengan rekaman asli.
    say(r.check.mismatch ? `Rekaman beda dengan naskah: "${r.check.spoken}"` : voice ? 'Rekaman tersimpan dan dikonversi' : 'Suara asli tersimpan');
  }, [episode, d, say, task, setBeatAudio]);

  // ── Sutradara ────────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Model yang dikirim: pilihan lab → (kosong) biarkan videokit-api memakai pemetaan peran / default App. Bila App
   * belum punya model default dan peran belum dipetakan, pakai model llm pertama yang tersedia agar lab tetap jalan.
   */
  const pickModel = useCallback((role: 'script' | 'director'): string | undefined => {
    if (settings.model) return settings.model;
    if (!models || models.roles.find((r) => r.role === role)?.model || models.data.some((m) => m.is_default)) return undefined;
    return models.data.find((m) => m.available)?.id;
  }, [settings.model, models]);

  // Mode manual: tiap panggilan LLM (termasuk putaran perbaikan) menunggu jawaban yang ditempel pengguna.
  const manualCall = useCallback<LlmCall>((req) => new Promise<LlmReply>((resolve, reject) => {
    manualWait.current = { resolve, reject };
    setManual((prev) => ({ req, round: req.messages.some((m) => m.role === 'assistant') ? (prev?.round ?? 0) + 1 : 0 }));
    setManualAnswer('');
    setCopied(null);
  }), []);
  const call: LlmCall = settings.llmMode === 'manual' ? manualCall : llmCall;

  const submitManual = () => {
    if (!manualAnswer.trim()) return;
    manualWait.current?.resolve({ content: manualAnswer, model: MANUAL_MODEL });
    manualWait.current = null;
    setManual(null);
  };
  const cancelManual = () => {
    manualWait.current?.reject(new Error('dibatalkan'));
    manualWait.current = null;
    setManual(null);
  };
  const copyPrompt = async (label: string, text: string) => {
    if (await copyText(text)) setCopied(label);
    else say('Gagal menyalin: izinkan akses clipboard, atau blok teks prompt lalu salin manual');
  };
  const manualPrompt = useMemo(() => (manual ? chatPrompt(manual.req.messages) : null), [manual]);
  // Kotak manual ada di atas halaman: bawa ke layar tiap kali ada permintaan baru (pengguna biasanya sedang di bawah).
  useEffect(() => { if (manual) manualRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [manual]);

  const episodeSettings = useCallback(() => ({ style: settings.style, language: settings.language, narrator: { voice: d.narrator } }), [settings, d]);

  const doScript = async () => {
    const t0 = performance.now();
    const r = await task('Tulis naskah', () => writeScript(call, { idea, cast, targetSeconds, language: settings.language }, { model: pickModel('script') }));
    if (!r) return;
    setLastRun(runInfo('naskah', r, performance.now() - t0));
    if (r.ok) { setScript(r.value); say(`Naskah: ${r.value.lines.length} baris`); }
  };

  const doStoryboard = async () => {
    if (!script) return;
    const t0 = performance.now();
    const r = await task('Buat storyboard', () => makeStoryboard(call, { script, cast, settings: episodeSettings() }, { model: pickModel('director'), episodeId: episodeId ?? undefined }));
    if (!r) return;
    setLastRun(runInfo('storyboard', r, performance.now() - t0));
    if (!r.ok) return;
    setEpisode(r.value);
    setResult(null);
    say(`Storyboard valid (${r.value.scenes.length} scene, perbaikan ${r.repairs}×)`);
    await runAutoVoices(r.value);
  };

  const doRevise = async () => {
    if (!episode || !instruction.trim()) return;
    const t0 = performance.now();
    const r = await task('Revisi scene', () => reviseScene(call, { episode, sceneIndex: reviseIdx, instruction }, { model: pickModel('director'), episodeId: episodeId ?? undefined }));
    if (!r) return;
    setLastRun(runInfo('revisi scene', r, performance.now() - t0));
    if (r.ok) setProposal({ episode: r.value, scene: reviseIdx });
  };

  const acceptProposal = async () => {
    if (!proposal) return;
    setEpisode(proposal.episode);
    setProposal(null);
    setInstruction('');
    await runAutoVoices(proposal.episode);
  };

  // AS-D7: storyboard naskah yang sama di beberapa model.
  const runTrials = async () => {
    if (!script || !trialModels.length) return;
    setTrials(trialModels.map((model) => ({ model })));
    await task('Uji model', async () => {
      for (const model of trialModels) {
        const t0 = performance.now();
        try {
          const r = await makeStoryboard(llmCall, { script, cast, settings: episodeSettings() }, { model });
          setTrials((ts) => ts.map((t) => (t.model === model ? { model, info: runInfo('storyboard', r, performance.now() - t0), episode: r.ok ? r.value : undefined } : t)));
        } catch (e) {
          setTrials((ts) => ts.map((t) => (t.model === model ? { model, error: errText(e) } : t)));
        }
      }
    });
  };

  // ── Simpan / muat ────────────────────────────────────────────────────────────────────────────────────────

  const save = async () => {
    if (!episode) return;
    const body = { name: episode.meta.title.slice(0, 80), schema_version: SCHEMA_VERSION, kit_version: KIT_VERSION, doc: episode };
    const r = await task('Simpan episode', () => (episodeId ? updateAnimDocument('episodes', episodeId, body) : createAnimDocument('episodes', body)));
    if (!r) return;
    setEpisodeId(r.id);
    setSaved((s) => [{ id: r.id, name: r.name, updatedAt: r.updated_at }, ...s.filter((x) => x.id !== r.id)]);
    say('Episode tersimpan di akun');
  };

  const load = async (id: string) => {
    const r = await task('Muat episode', () => getAnimDocument<AnimEpisode>('episodes', id));
    if (!r?.doc) return;
    openEpisode(r.doc, r.id);
    say(`Episode "${r.name}" dimuat`);
  };

  /** Ganti episode yang sedang dikerjakan (muat / impor / baru). */
  const openEpisode = (ep: AnimEpisode | null, id: string | null) => {
    setEpisode(ep);
    setEpisodeId(id);
    if (ep) setCast(ep.characters);
    setResult(null);
    setInspect(null);
    setProposal(null);
    setChecks({});
  };

  const remove = async (item: SavedEpisode) => {
    if (!window.confirm(`Hapus episode "${item.name}" dari akun? Tindakan ini tidak bisa dibatalkan.`)) return;
    const r = await task('Hapus episode', () => deleteAnimDocument('episodes', item.id));
    if (!r) return;
    setSaved((s) => s.filter((x) => x.id !== item.id));
    if (episodeId === item.id) setEpisodeId(null);
    say(`Episode "${item.name}" dihapus`);
  };

  const newEpisode = () => {
    if (episode && !window.confirm('Mulai episode baru? Episode yang sedang dibuka (draf) akan ditutup; yang sudah disimpan ke akun tetap ada.')) return;
    openEpisode(null, null);
    setScript(null);
    setLastRun(null);
    say('Episode baru');
  };

  /** Impor JSON: episode lengkap, atau hanya { scenes, bgm } (dilengkapi pemeran & pengaturan lab). */
  const importJson = () => {
    let raw: unknown;
    try {
      raw = JSON.parse(importText);
    } catch (e) {
      setImportIssues([{ path: '', message: `JSON tidak valid: ${(e as Error).message}` }]);
      return;
    }
    const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    if (!obj || !Array.isArray(obj.scenes)) {
      setImportIssues([{ path: 'scenes', message: 'harus berisi array scenes' }]);
      return;
    }
    const candidate = obj.characters && obj.meta ? obj : assembleEpisode(obj, cast, { ...episodeSettings(), title: episode?.meta.title });
    const v = validateEpisode(candidate);
    if (!v.ok) { setImportIssues(v.issues); return; }
    openEpisode(v.value, null);
    setImportIssues(null);
    setImportText('');
    say(`JSON diimpor (${v.value.scenes.length} scene)`);
  };

  const copyEpisodeJson = async () => {
    if (episode && await copyText(JSON.stringify(episode, null, 2))) say('JSON episode disalin');
  };

  const doRender = async () => {
    const r = await task('Render', () => preview.render());
    if (r) { setResult(r); say(`Render selesai: ${r.text}`); }
  };

  // ── Tampilan ─────────────────────────────────────────────────────────────────────────────────────────────

  const summary = useMemo(() => (episode ? voiceSummary(episode, d) : null), [episode, d]);
  const overlaySettings = episode?.overlay ?? episode?.scenes[0]?.overlay ?? {};
  const overlayFontSize = { ...OVERLAY_FONT_SIZE_DEFAULTS, ...overlaySettings.fontSize };
  const overlayPosition = { ...OVERLAY_POSITION_DEFAULTS, ...overlaySettings.position };
  const updateEpisodeOverlayText = (key: 'tag' | 'headline' | 'subtext', value: string) => {
    if (!episode) return;
    const current = episode.overlay ?? episode.scenes[0]?.overlay ?? {};
    setEpisode(setEpisodeOverlay(episode, { ...current, [key]: value || undefined }));
    setResult(null);
  };
  const updateEpisodeOverlayFontSize = (key: 'tag' | 'headline' | 'subtext', value: number) => {
    if (!episode) return;
    const current = episode.overlay ?? episode.scenes[0]?.overlay ?? {};
    setEpisode(setEpisodeOverlay(episode, { ...current, fontSize: { ...current.fontSize, [key]: value } }));
    setResult(null);
  };
  const updateEpisodeOverlayPosition = (key: 'horizontal', value: OverlayAlignment) => {
    if (!episode) return;
    const current = episode.overlay ?? episode.scenes[0]?.overlay ?? {};
    setEpisode(setEpisodeOverlay(episode, { ...current, position: { ...current.position, [key]: value } }));
    setResult(null);
  };
  const updateEpisodeOverlayVerticalPosition = (value: OverlayVerticalPosition) => {
    if (!episode) return;
    const current = episode.overlay ?? episode.scenes[0]?.overlay ?? {};
    setEpisode(setEpisodeOverlay(episode, { ...current, position: { ...current.position, vertical: value } }));
    setResult(null);
  };
  const clearEpisodeOverlay = () => {
    if (!episode) return;
    setEpisode(setEpisodeOverlay(episode, {}));
    setResult(null);
  };
  const addSavedCharacter = () => {
    const saved = characterCatalog.find((x) => x.documentId === selectedCharacterDocument);
    if (!saved) return;
    if (!cast[saved.character.id] && Object.keys(cast).length >= MAX_CAST) {
      setCharacterCatalogError(`Pemeran episode maksimal ${MAX_CAST} karakter.`);
      return;
    }
    const next = putCharacter(cast, episode, saved.character);
    setCast(next.cast);
    if (next.episode) setEpisode(next.episode);
    setCharacterCatalogError(null);
    setCastNote(null);
    say(`${cast[saved.character.id] ? 'Karakter diperbarui dari koleksi' : 'Karakter ditambahkan ke pemeran'}: ${saved.character.name}`);
  };
  const addSavedObject = () => {
    const savedObject = objectCatalog.find((item) => item.documentId === selectedObjectDocument);
    if (!savedObject) return;
    const id = objectCastId(savedObject.documentId);
    if (!cast[id] && Object.keys(cast).length >= MAX_CAST) {
      setCharacterCatalogError(`Pemeran episode maksimal ${MAX_CAST} karakter.`);
      return;
    }
    const animal = objectCharacterFromTemplate(F1_CHARACTERS.char_dimas!, savedObject.documentId, savedObject.name, savedObject.template);
    const next = putCharacter(cast, episode, animal);
    setCast(next.cast);
    if (next.episode) setEpisode(next.episode);
    setCharacterCatalogError(null);
    setCastNote(null);
    say(`${cast[id] ? 'Template hewan diperbarui' : 'Template hewan ditambahkan'} ke pemeran: ${animal.name}`);
  };
  const removeCharacter = (ch: CharacterSpec) => {
    const blocker = removeBlocker(ch.id, cast, castUsage(ch.id, script, episode));
    if (blocker) { setCastNote({ id: ch.id, text: blocker }); return; }
    if (!window.confirm(`Keluarkan ${ch.name} dari pemeran episode ini? Karakter di koleksi Galeri tidak akan dihapus.`)) return;
    const next = dropCharacter(cast, episode, ch.id);
    setCast(next.cast);
    if (next.episode) setEpisode(next.episode);
    setSelectedCharacterDocument('');
    setCastNote(null);
    say(`${ch.name} dikeluarkan dari pemeran episode; karakter di koleksi tetap tersimpan`);
  };
  const setDefaults = (patch: Partial<VoiceDefaults>) => setSettings((s) => ({ ...s, defaults: { ...s.defaults, ...patch } }));
  const setNarrator = (patch: Partial<TtsVoiceSpec>) => {
    const narrator = { ...d.narrator, ...patch };
    setDefaults({ narrator });
    setEpisode((ep) => (ep ? { ...ep, narrator: { voice: narrator } } : ep));
  };
  const pct = preview.progress ? Math.round(preview.progress.progress * 100) : 0;
  const selectedObject = objectCatalog.find((item) => item.documentId === selectedObjectDocument);
  const selectedObjectId = selectedObject ? objectCastId(selectedObject.documentId) : '';

  // Seret di pratinjau saat tab Kamera terbuka: kiri-kanan = putar, atas-bawah = naik/turun, scroll = zoom.
  // Digabung per frame (episode dimuat ulang ke panggung tiap perubahan).
  const camEditing = !!(episode && inspect && inspectTab === 'kamera');
  const applyCamDrag = () => {
    const g = drag.current;
    if (!g) return;
    g.raf = 0;
    if (!g.dx && !g.dy && g.zoom === 1) return;
    const { dx, dy, zoom } = g;
    g.dx = 0; g.dy = 0; g.zoom = 1;
    setEpisode((ep) => {
      if (!ep || !inspect) return ep;
      const { camera } = beatCamera(ep, inspect.scene, inspect.beat);
      const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
      return setBeatCamera(ep, inspect.scene, inspect.beat, {
        ...camera,
        orbit: clamp((camera.orbit ?? 0) - dx * 0.3, -75, 75),
        tilt: clamp((camera.tilt ?? 0) + dy * 0.2, -30, 45),
        zoom: clamp((camera.zoom ?? 1) * zoom, 0.5, 2),
      });
    });
  };
  const queueCamDrag = () => { if (drag.current && !drag.current.raf) drag.current.raf = requestAnimationFrame(applyCamDrag); };
  const camHandlers = camEditing ? {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, zoom: 1, raf: 0 };
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const g = drag.current;
      if (!g || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      g.dx += e.clientX - g.x; g.dy += e.clientY - g.y; g.x = e.clientX; g.y = e.clientY;
      queueCamDrag();
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => { e.currentTarget.releasePointerCapture(e.pointerId); },
    onWheel: (e: React.WheelEvent<HTMLDivElement>) => {
      drag.current ??= { x: 0, y: 0, dx: 0, dy: 0, zoom: 1, raf: 0 };
      drag.current.zoom *= Math.exp(-e.deltaY * 0.0015);
      queueCamDrag();
    },
  } : {};

  // Kotak mode manual: tampil di kartu tugasnya (naskah/storyboard di kartu 3, revisi di kartu 5).
  const manualPanel = manual && manualPrompt ? (
    <div ref={manualRef} className={styles.manual} role="region" aria-labelledby="manual-title">
      <h2 id="manual-title" className={styles.h2}>
        Mode manual · {manual.req.task}{manual.round > 0 ? ` · perbaikan ${manual.round}` : ''}
      </h2>
      <ol className={styles.steps}>
        <li>{manualPrompt.followUp
          ? 'Jawaban sebelumnya belum valid. Kirim prompt perbaikan di percakapan chat yang sama (atau prompt lengkap di chat baru).'
          : 'Salin prompt, tempel di chat web (ChatGPT, Gemini, Claude, dst.), kirim.'}</li>
        <li>Salin seluruh jawaban chat, tempel di kotak bawah, tekan Pakai jawaban.</li>
      </ol>
      <div className={styles.row}>
        {manualPrompt.followUp && (
          <button className="vk-btn" onClick={() => void copyPrompt('perbaikan', manualPrompt.followUp!)}>
            {copied === 'perbaikan' ? 'Tersalin ✓' : 'Salin prompt perbaikan'}
          </button>
        )}
        <button className={manualPrompt.followUp ? 'vk-btn vk-btn-ghost' : 'vk-btn'} onClick={() => void copyPrompt('lengkap', manualPrompt.full)}>
          {copied === 'lengkap' ? 'Tersalin ✓' : manualPrompt.followUp ? 'Salin prompt lengkap (chat baru)' : 'Salin prompt'}
        </button>
        <span className="vk-muted">{manualPrompt.full.length.toLocaleString('id-ID')} karakter</span>
      </div>
      <details>
        <summary>Lihat prompt</summary>
        <pre className={styles.json}>{manualPrompt.followUp ?? manualPrompt.full}</pre>
      </details>
      <textarea className={styles.textarea} rows={8} value={manualAnswer} onChange={(e) => setManualAnswer(e.target.value)}
        placeholder="Tempel jawaban JSON dari chat di sini" aria-label="Jawaban dari chat web" />
      <div className={styles.row}>
        <button className="vk-btn" disabled={!manualAnswer.trim()} onClick={submitManual}>Pakai jawaban</button>
        <button className="vk-btn vk-btn-ghost" onClick={cancelManual}>Batal</button>
      </div>
    </div>
  ) : null;
  const manualHere = (tasks: readonly string[]) => (manual && tasks.includes(manual.req.task) ? manualPanel : null);

  return (
    <main className="vk-container">
      <h1 className={styles.title}>Anim Director Lab</h1>
      <p className="vk-muted">
        Studio Animasi F2c: ide → naskah → storyboard → suara sementara → rekam beat → VC → pratinjau → render. Kit: <a href="/dev/anim-kit/">/dev/anim-kit/</a>.
        {usage && <> Kuota hari ini: {usage.data.map((u) => `${u.unit === 'llm_tokens' ? 'token AI' : 'detik audio'} ${u.used.toLocaleString('id-ID')}/${u.limit.toLocaleString('id-ID')}`).join(' · ')}.</>}
      </p>
      {busy && <p className={styles.busy} role="status">{busy}…</p>}

      <div className={styles.grid}>
        <section className={`vk-card ${styles.stage}`}>
          <div className={`${styles.canvasWrap} ${camEditing ? styles.camEdit : ''}`} {...camHandlers}
            title={camEditing ? 'Seret untuk memutar/menaikkan kamera, scroll untuk zoom' : undefined}>
            <canvas ref={preview.canvasRef} width={preview.size.width} height={preview.size.height} className={styles.preview} aria-label="Pratinjau episode" />
            <canvas ref={preview.overlayRef} width={preview.size.width} height={preview.size.height} className={styles.overlay} aria-hidden="true" />
            {!episode && <p className={styles.empty}>Pratinjau muncul setelah storyboard dibuat.</p>}
          </div>
          <div className={styles.transport}>
            {preview.playing
              ? <button className="vk-btn" onClick={preview.pause} aria-label="Jeda">❚❚</button>
              : <button className="vk-btn" disabled={!preview.compiled} onClick={() => void preview.start(preview.timeRef.current >= (preview.compiled?.durationMs ?? 0) - 50 ? 0 : preview.timeRef.current)} aria-label="Putar">▶</button>}
            <input type="range" min={0} max={preview.compiled?.durationMs ?? 1} step={1000 / 30} value={preview.timeMs}
              onChange={(e) => preview.seek(+e.target.value)} aria-label="Posisi waktu" className={styles.scrub} />
            <span className={styles.mono}>{fmt(preview.timeMs)} / {fmt(preview.compiled?.durationMs ?? 0)}</span>
          </div>
        </section>

        <div className={styles.side}>
          <section className="vk-card">
            <h2 className={styles.h2}>Episode</h2>
            <p className="vk-muted">
              {episode ? <>Sedang dibuka: <strong>{episode.meta.title}</strong> · {episodeId ? 'tersimpan di akun' : 'draf (belum disimpan ke akun)'}</> : 'Belum ada episode dibuka.'}
              {' '}Draf kerja disimpan otomatis di browser ini.
            </p>
            <div className={styles.row}>
              <button className="vk-btn vk-btn-ghost" disabled={!!busy} onClick={newEpisode}>Episode baru</button>
              <button className="vk-btn vk-btn-ghost" disabled={!!busy || !episode} onClick={() => void save()}>{episodeId ? 'Simpan perubahan' : 'Simpan ke akun'}</button>
              <button className="vk-btn vk-btn-ghost" disabled={!episode} onClick={() => void copyEpisodeJson()}>Salin JSON</button>
              <button className="vk-btn vk-btn-ghost" onClick={refreshSaved}>Muat ulang daftar</button>
            </div>
            {savedError && <p className={styles.warn}>Daftar episode tidak bisa dimuat: {savedError}</p>}
            {!savedError && !saved.length && <p className="vk-muted">Belum ada episode tersimpan di akun.</p>}
            {saved.length > 0 && (
              <ul className={styles.savedList}>
                {saved.map((it) => (
                  <li key={it.id} className={it.id === episodeId ? styles.activeBeat : ''}>
                    <span className={styles.savedName}>
                      <strong>{it.name}</strong>
                      <span className="vk-muted"> · {new Date(it.updatedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    </span>
                    <button className="vk-btn vk-btn-ghost" disabled={!!busy} onClick={() => void load(it.id)}>{it.id === episodeId ? 'Muat ulang' : 'Muat'}</button>
                    <button className="vk-btn vk-btn-ghost" disabled={!!busy} onClick={() => void remove(it)} aria-label={`Hapus ${it.name}`}>Hapus</button>
                  </li>
                ))}
              </ul>
            )}
            <details>
              <summary>Impor JSON</summary>
              <textarea className={styles.textarea} rows={5} value={importText} onChange={(e) => setImportText(e.target.value)}
                placeholder='Tempel JSON episode lengkap, atau hanya { "scenes": [...] } (pemeran & pengaturan diambil dari lab)' aria-label="JSON episode untuk diimpor" />
              <div className={styles.row}><button className="vk-btn" disabled={!importText.trim()} onClick={importJson}>Impor</button></div>
              {importIssues && <pre className={`${styles.json} ${styles.fail}`}>{formatIssues(importIssues)}</pre>}
            </details>
          </section>

          <section className="vk-card">
            <h2 className={styles.h2}>1. Pengaturan</h2>
            <div className={styles.form}>
              <label>Gaya
                <select value={settings.style} onChange={(e) => setSettings((s) => ({ ...s, style: e.target.value as StyleId }))}>
                  <option value="toy">Mainan halus</option><option value="flat">Low-poly flat</option>
                </select>
              </label>
              <label>Dimensi video
                <select value={settings.outputPreset} onChange={(e) => setSettings((s) => ({ ...s, outputPreset: e.target.value as AnimOutputPreset }))}>
                  {ANIM_OUTPUT_FORMATS.map((format) => {
                    const output = ANIM_OUTPUT_PRESETS[format];
                    return <option key={format} value={format}>{output.label} · {output.width}×{output.height}</option>;
                  })}
                </select>
              </label>
              <label>Bahasa <input value={settings.language} maxLength={2} onChange={(e) => setSettings((s) => ({ ...s, language: e.target.value.toLowerCase() }))} /></label>
              <label>Mode LLM
                <select value={settings.llmMode} onChange={(e) => setSettings((s) => ({ ...s, llmMode: e.target.value as LabSettings['llmMode'] }))}>
                  <option value="api">Lewat API (aitools)</option><option value="manual">Manual (salin ke chat web)</option>
                </select>
              </label>
              <label>Model LLM
                <select value={settings.model} disabled={settings.llmMode === 'manual'} onChange={(e) => setSettings((s) => ({ ...s, model: e.target.value }))}>
                  <option value="">Sesuai peran ({models?.roles.find((r) => r.role === 'director')?.model ?? (models?.data.some((m) => m.is_default) ? 'default App' : `belum ada default → ${models?.data.find((m) => m.available)?.id ?? 'tidak ada model'}`)})</option>
                  {models?.data.map((m) => <option key={m.id} value={m.id} disabled={!m.available}>{m.id}{m.json_mode ? ` · ${m.json_mode}` : ''}</option>)}
                </select>
              </label>
              <label>Narator (TTS) <input value={d.narrator.model} onChange={(e) => setNarrator({ model: e.target.value })} /></label>
              <label>Suara narator <input value={d.narrator.voice ?? ''} onChange={(e) => setNarrator({ voice: e.target.value || undefined })} /></label>
              <label>Suara sementara <input value={`${d.temp.model}|${d.temp.voice ?? ''}`} onChange={(e) => { const [model, voice] = e.target.value.split('|'); setDefaults({ temp: { ...d.temp, model: model ?? '', voice: voice || undefined } }); }} aria-describedby="temp-hint" /></label>
              <label>Model VC <input value={d.vcModel} onChange={(e) => setDefaults({ vcModel: e.target.value })} /></label>
            </div>
            <p id="temp-hint" className="vk-muted">Suara sementara ditulis <code>model|suara</code>. Model harus terdaftar di console › Applications › VideoKit › AI Tools.</p>
            <h3 className={styles.h2}>Overlay global · seluruh episode</h3>
            <p className="vk-muted">Tag, headline, dan subtext berlaku di semua scene. Ukuran huruf memakai acuan px pada lebar 1080 dan diskalakan sesuai format video. Simpan episode untuk mempertahankan perubahan.</p>
            <div className={styles.form}>
              <label>Tag
                <input value={overlaySettings.tag ?? ''} maxLength={20} disabled={!episode}
                  onChange={(e) => updateEpisodeOverlayText('tag', e.target.value)} />
              </label>
              <label>Headline
                <input value={overlaySettings.headline ?? ''} maxLength={60} disabled={!episode}
                  onChange={(e) => updateEpisodeOverlayText('headline', e.target.value)} />
              </label>
              <label>Subtext
                <textarea className={styles.textarea} rows={2} value={overlaySettings.subtext ?? ''} maxLength={90} disabled={!episode}
                  onChange={(e) => updateEpisodeOverlayText('subtext', e.target.value)} />
              </label>
              <label>Ukuran huruf tag · {overlayFontSize.tag}px @1080
                <input type="range" min={14} max={64} step={1} value={overlayFontSize.tag} disabled={!episode}
                  onChange={(e) => updateEpisodeOverlayFontSize('tag', Number(e.target.value))} />
              </label>
              <label>Ukuran huruf headline · {overlayFontSize.headline}px @1080
                <input type="range" min={28} max={120} step={1} value={overlayFontSize.headline} disabled={!episode}
                  onChange={(e) => updateEpisodeOverlayFontSize('headline', Number(e.target.value))} />
              </label>
              <label>Ukuran huruf subtext · {overlayFontSize.subtext}px @1080
                <input type="range" min={18} max={80} step={1} value={overlayFontSize.subtext} disabled={!episode}
                  onChange={(e) => updateEpisodeOverlayFontSize('subtext', Number(e.target.value))} />
              </label>
              <label>Posisi horizontal
                <select value={overlayPosition.horizontal} disabled={!episode}
                  onChange={(e) => updateEpisodeOverlayPosition('horizontal', e.target.value as OverlayAlignment)}>
                  {OVERLAY_ALIGNMENTS.map((alignment) => (
                    <option key={alignment} value={alignment}>{alignment === 'left' ? 'Kiri' : alignment === 'right' ? 'Kanan' : 'Tengah'}</option>
                  ))}
                </select>
              </label>
              <label>Posisi vertikal
                <select value={overlayPosition.vertical} disabled={!episode}
                  onChange={(e) => updateEpisodeOverlayVerticalPosition(e.target.value as OverlayVerticalPosition)}>
                  {OVERLAY_VERTICAL_POSITIONS.map((position) => (
                    <option key={position} value={position}>{position === 'top' ? 'Atas' : position === 'bottom' ? 'Bawah' : 'Tengah'}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className={styles.row}>
              <button className="vk-btn vk-btn-ghost" disabled={!episode} onClick={clearEpisodeOverlay}>Hapus overlay seluruh episode</button>
            </div>
          </section>

          <section className="vk-card">
            <div className={styles.castHead}>
              <h2 className={styles.h2}>2. Pemeran <span className="vk-muted">({Object.keys(cast).length})</span></h2>
              <a className="vk-btn vk-btn-ghost" href="/dev/anim-kit/">Kelola karakter di Galeri</a>
            </div>
            <p className="vk-muted">Pilih karakter tersimpan dari Galeri atau keluarkan dari pemeran episode. Untuk mengubah nama, tampilan, sifat, atau suara, buka Galeri. Maksimal {MAX_CAST} pemeran; tiap scene memakai 1–4 tokoh.</p>
            <div className={styles.row}>
              <select aria-label="Karakter tersimpan dari Galeri" value={selectedCharacterDocument}
                onChange={(e) => setSelectedCharacterDocument(e.target.value)}>
                <option value="">{characterCatalogLoading ? 'Memuat koleksi…' : 'Pilih karakter dari Galeri'}</option>
                {characterCatalog.map((item) => (
                  <option key={item.documentId} value={item.documentId}>
                    {item.character.name}{cast[item.character.id] ? ' · sudah di pemeran' : ''}
                  </option>
                ))}
              </select>
              <button className="vk-btn" disabled={!!busy || !selectedCharacterDocument || (Object.keys(cast).length >= MAX_CAST &&
                !characterCatalog.some((x) => x.documentId === selectedCharacterDocument && cast[x.character.id]))}
                onClick={addSavedCharacter}>Pilih karakter</button>
              <button className="vk-btn vk-btn-ghost" disabled={characterCatalogLoading} onClick={refreshCharacterCatalog}>Muat ulang koleksi</button>
            </div>
            <div className={styles.row}>
              <select aria-label="Template objek tersimpan dari Galeri" value={selectedObjectDocument}
                onChange={(e) => setSelectedObjectDocument(e.target.value)}>
                <option value="">{characterCatalogLoading ? 'Memuat template…' : 'Pilih template hewan/objek'}</option>
                {objectCatalog.map((item) => (
                  <option key={item.documentId} value={item.documentId}>
                    {item.name}{cast[objectCastId(item.documentId)] ? ' · sudah di pemeran' : ''}
                  </option>
                ))}
              </select>
              <button className="vk-btn" disabled={!!busy || !selectedObjectDocument || (Object.keys(cast).length >= MAX_CAST && !cast[selectedObjectId])}
                onClick={addSavedObject}>Pilih hewan/objek</button>
            </div>
            {characterCatalogError && <p className={styles.warn} role="alert">{characterCatalogError}</p>}
            {!characterCatalogLoading && !characterCatalog.length && !objectCatalog.length && !characterCatalogError && (
              <p className="vk-muted">Belum ada karakter tersimpan. Buat dan simpan karakter di Galeri Kit Animasi terlebih dahulu.</p>
            )}
            <ul className={styles.cast}>
              {Object.values(cast).map((c) => {
                const voiceLabel = c.voice?.mode === 'tts'
                  ? `TTS · ${c.voice.model}${c.voice.voice ? ` / ${c.voice.voice}` : ''}`
                  : c.voice?.mode === 'vc'
                    ? `VC · ${c.voice.character ?? (c.voice.voiceRef ? 'suara milik akun' : 'default')} · ${c.voice.model}`
                    : `Suara default lab · ${d.vcModel}`;
                return (
                  <li key={c.id}>
                    <div className={styles.castName}>
                      <strong>{c.name}</strong> <span className="vk-muted">{c.objectTemplate ? `Hewan/objek · ${c.objectTemplate.species}` : c.personality}</span>
                      <span className={styles.castActions}>
                        <button className="vk-btn vk-btn-ghost" disabled={!!busy} onClick={() => removeCharacter(c)}
                          aria-label={`Keluarkan ${c.name} dari pemeran`}>Keluarkan</button>
                      </span>
                    </div>
                    {castNote?.id === c.id && <p className={styles.warn} role="status">{castNote.text}</p>}
                    {!c.objectTemplate && <p className="vk-muted">{voiceLabel}</p>}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="vk-card">
            <h2 className={styles.h2}>3. Ide → naskah → storyboard</h2>
            <textarea className={styles.textarea} rows={3} value={idea} onChange={(e) => setIdea(e.target.value)} aria-label="Ide episode" />
            <div className={styles.row}>
              <label className={styles.inline}>Durasi ±<input type="number" min={15} max={90} value={targetSeconds} onChange={(e) => setTargetSeconds(+e.target.value)} /> dtk</label>
              <label className={styles.inline}>
                <input type="checkbox" checked={settings.llmMode === 'manual'}
                  onChange={(e) => setSettings((s) => ({ ...s, llmMode: e.target.checked ? 'manual' : 'api' }))} />
                Manual (salin ke chat web)
              </label>
              <button className="vk-btn" disabled={!!busy || !idea.trim()} onClick={() => void doScript()}>Tulis naskah</button>
              <button className="vk-btn" disabled={!!busy || !script} onClick={() => void doStoryboard()}>Buat storyboard</button>
            </div>
            {script && <pre className={styles.script}>{script.title}{'\n\n'}{scriptToText(script, cast)}</pre>}
            {settings.llmMode === 'manual' && !manual && (
              <p className="vk-muted">Mode manual: tekan Tulis naskah / Buat storyboard, lalu prompt dan kotak jawaban muncul di sini.</p>
            )}
            {manualHere(['script', 'storyboard'])}
            {lastRun && (
              <div className={lastRun.ok ? styles.ok : styles.fail}>
                <p className={styles.mono}>{lastRun.task}: {lastRun.ok ? 'valid' : 'gagal'} · {lastRun.model} · perbaikan {lastRun.repairs}× · {lastRun.tokens.toLocaleString('id-ID')} token · {(lastRun.ms / 1000).toFixed(1)} dtk</p>
                {!lastRun.ok && <pre className={styles.json}>{formatIssues(lastRun.issues)}</pre>}
                {lastRun.missing.length > 0 && (
                  <p className="vk-muted">Aset tidak ada (diganti): {lastRun.missing.map((m) => `${m.requested} → ${m.replacement ?? 'dibuang'}`).join(', ')}</p>
                )}
              </div>
            )}
          </section>

          {episode && (
            <section className="vk-card">
              <h2 className={styles.h2}>4. Beat: suara, kamera, aktor, gerak</h2>
              <p className="vk-muted">Klik kalimat untuk membuka pengaturan beat: suara (rekam / buat ulang), kamera, posisi & putar tokoh, gesture. Bagian yang diatur manual dikunci 🔒 dari revisi sutradara.</p>
              {summary && (
                <p className="vk-muted">
                  {(Object.keys(summary) as BeatVoiceStatus[]).filter((k) => summary[k]).map((k) => `${VOICE_STATUS_LABEL[k]} ${summary[k]}`).join(' · ')}
                </p>
              )}
              <div className={styles.row}>
                <button className="vk-btn vk-btn-ghost" disabled={!!busy} onClick={() => void runAutoVoices(episode)}>Lengkapi suara otomatis</button>
              </div>
              <ol className={styles.beats}>
                {episode.scenes.map((s, si) => (
                  <li key={s.id}>
                    <p className={styles.sceneTitle}>Scene {si + 1} · {s.environment}</p>
                    <ol className={styles.beatList}>
                      {s.beats.map((b, bi) => {
                        const status = beatVoiceStatus(episode, b, d);
                        const vc = speakerVoice(episode, b.speaker, d).mode === 'vc';
                        const cb = preview.compiled?.scenes[si]?.beats[bi];
                        const check = checks[`${si}.${bi}`];
                        return (
                          <li key={bi} className={cb && preview.timeMs >= cb.startMs && preview.timeMs < cb.endMs ? styles.activeBeat : ''}>
                            <button className={styles.beatText} aria-expanded={inspect?.scene === si && inspect.beat === bi} onClick={() => {
                              if (cb) preview.seek(cb.startMs + 1);
                              setInspect((cur) => (cur?.scene === si && cur.beat === bi ? null : { scene: si, beat: bi }));
                            }}>
                              <strong>{speakerName(b.speaker)}:</strong> {b.line}
                            </button>
                            <span className={`${styles.badge} ${styles[status]}`}>{beatVoiceLabel(status, b)}</span>
                            {typeof b.audio === 'object' && <BeatAudioButton audio={b.audio} label={`Putar suara ${speakerName(b.speaker)}`} onError={say} />}
                            {vc && <button className="vk-btn vk-btn-ghost" disabled={!!busy} onClick={() => {
                              if (cb) preview.seek(cb.startMs + 1);
                              setInspect({ scene: si, beat: bi }); setInspectTab('suara');
                            }} aria-label={`Rekam kalimat ${speakerName(b.speaker)}`}>🎙</button>}
                            {check?.mismatch && !(inspect?.scene === si && inspect.beat === bi) && <span className={`${styles.badge} ${styles.stale}`}>cek naskah</span>}
                            {inspect?.scene === si && inspect.beat === bi && (
                              <BeatInspector
                                voice={(
                                  <div className={styles.voiceTab}>
                                    <p className="vk-muted">
                                      {vc
                                        ? 'Act as character: rekam/unggah kalimat ini, lalu dikonversi ke suara tokoh — atau simpan sebagai suara asli.'
                                        : `TTS ${speakerVoice(episode, b.speaker, d).model}. Bisa diganti voice over suara asli: rekam/unggah lalu Simpan suara asli.`}
                                      {' '}Status: {beatVoiceLabel(status, b)}.
                                    </p>
                                    {(
                                      <BeatRecorder
                                        key={`${si}.${bi}`}
                                        beat={b}
                                        speakerName={speakerName(b.speaker)}
                                        guideMs={typeof b.audio === 'object' ? b.audio.durationMs : estimateSpeechMs(b.line)}
                                        busy={!!busy}
                                        canConvert={vc}
                                        converted={typeof b.audio === 'object' && (b.audio.source === 'vc' || b.audio.source === 'asli') ? b.audio : undefined}
                                        onError={say}
                                        onSave={(wav, convert) => void saveTake({ scene: si, beat: bi }, wav, convert)}
                                      />
                                    )}
                                    {!vc && typeof b.audio === 'object' && b.audio.source !== 'asli' && (
                                      <p className={styles.row}><BeatAudioButton audio={b.audio} label="Putar suara" onError={say} /> {(b.audio.durationMs / 1000).toFixed(1)} dtk</p>
                                    )}
                                    {check?.mismatch && (
                                      <div className={styles.warn}>
                                        Terdengar: “{check.spoken}”
                                        <button className="vk-btn vk-btn-ghost" onClick={() => {
                                          const nb = acceptSpoken(b, check.spoken);
                                          setBeatAudio({ scene: si, beat: bi }, b.line, typeof nb.audio === 'object' ? nb.audio : undefined, { line: nb.line });
                                          setChecks((c) => { const n = { ...c }; delete n[`${si}.${bi}`]; return n; });
                                        }}>Pakai kalimat yang diucapkan</button>
                                        <span className="vk-muted">atau rekam ulang di atas</span>
                                      </div>
                                    )}
                                    <div className={styles.row}>
                                      {typeof b.audio === 'object' && b.audio.source === 'asli' ? (
                                        <button className="vk-btn vk-btn-ghost" disabled={!!busy} onClick={() => void dropOriginal({ scene: si, beat: bi })}>
                                          ✕ Buang suara asli ({vc ? 'pakai suara sementara' : 'kembali ke TTS'})
                                        </button>
                                      ) : (
                                        <button className="vk-btn vk-btn-ghost" disabled={!!busy} onClick={() => void redoBeat({ scene: si, beat: bi })}>
                                          ↻ {vc ? 'Buat suara sementara (TTS)' : 'Buat ulang suara'}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}
                                episode={episode} scene={si} beat={bi}
                                durationSec={cb ? (cb.speechEndMs - cb.startMs) / 1000 : 3}
                                tab={inspectTab} onTab={setInspectTab}
                                onChange={(next) => { setEpisode(next); setResult(null); }}
                                speakerName={speakerName}
                                onSave={() => void save()}
                                saveLabel={episodeId ? 'Simpan perubahan ke akun' : 'Simpan episode ke akun'}
                                saveDisabled={!!busy}
                              />
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {episode && (
            <section className="vk-card">
              <h2 className={styles.h2}>5. Revisi scene</h2>
              <div className={styles.row}>
                <select aria-label="Scene" value={reviseIdx} onChange={(e) => setReviseIdx(+e.target.value)}>
                  {episode.scenes.map((s, i) => <option key={s.id} value={i}>Scene {i + 1} · {s.id}</option>)}
                </select>
              </div>
              <textarea className={styles.textarea} rows={2} value={instruction} placeholder="mis. lebih dramatis, Pak Bowo jatuh dari kursi" onChange={(e) => setInstruction(e.target.value)} aria-label="Instruksi revisi" />
              <div className={styles.row}><button className="vk-btn" disabled={!!busy || !instruction.trim()} onClick={() => void doRevise()}>Minta ke sutradara</button></div>
              {manualHere(['revise-scene'])}
              {proposal && (
                <div className={styles.diff}>
                  <p><strong>Usulan scene {proposal.scene + 1}</strong></p>
                  <ol>
                    {proposal.episode.scenes[proposal.scene]!.beats.map((b, i) => {
                      const old = episode.scenes[proposal.scene]!.beats[i];
                      const same = old && old.speaker === b.speaker && old.line === b.line;
                      return <li key={i} className={same ? '' : styles.changed}>{speakerName(b.speaker)}: {b.line}{typeof b.audio === 'object' ? ' 🔊' : ''}</li>;
                    })}
                  </ol>
                  <div className={styles.row}>
                    <button className="vk-btn" onClick={() => void acceptProposal()}>Terima</button>
                    <button className="vk-btn vk-btn-ghost" onClick={() => setProposal(null)}>Tolak</button>
                  </div>
                </div>
              )}
            </section>
          )}

          {script && models && (
            <section className="vk-card">
              <h2 className={styles.h2}>6. Uji model LLM (AS-D7)</h2>
              <p className="vk-muted">Naskah yang sama dijadikan storyboard di tiap model. Catat juga penilaian cerita Anda per model.</p>
              <div className={styles.row}>
                {models.data.map((m) => (
                  <label key={m.id} className={styles.inline}>
                    <input type="checkbox" checked={trialModels.includes(m.id)} disabled={!m.available}
                      onChange={(e) => setTrialModels((t) => (e.target.checked ? [...t, m.id] : t.filter((x) => x !== m.id)))} />
                    {m.id}
                  </label>
                ))}
              </div>
              <button className="vk-btn" disabled={!!busy || !trialModels.length} onClick={() => void runTrials()}>Jalankan uji</button>
              {trials.length > 0 && (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead><tr><th>Model</th><th>Hasil</th><th>Perbaikan</th><th>Token</th><th>Waktu</th><th>Aset diganti</th><th /></tr></thead>
                    <tbody>
                      {trials.map((t) => (
                        <tr key={t.model}>
                          <td>{t.model}</td>
                          <td>{t.error ? `galat: ${t.error}` : t.info ? (t.info.ok ? (t.info.repairs ? 'valid setelah perbaikan' : 'valid langsung') : 'gagal') : '…'}</td>
                          <td>{t.info?.repairs ?? ''}</td>
                          <td>{t.info?.tokens.toLocaleString('id-ID') ?? ''}</td>
                          <td>{t.info ? `${(t.info.ms / 1000).toFixed(1)} dtk` : ''}</td>
                          <td>{t.info?.missing.length ?? ''}</td>
                          <td>{t.episode && <button className="vk-btn vk-btn-ghost" onClick={() => { setEpisode(t.episode!); void runAutoVoices(t.episode!); }}>Pakai</button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          <section className="vk-card">
            <h2 className={styles.h2}>7. Simpan &amp; render</h2>
            <div className={styles.row}>
              <button className="vk-btn vk-btn-ghost" disabled={!!busy || !episode} onClick={() => void save()}>{episodeId ? 'Simpan perubahan' : 'Simpan ke akun'}</button>
              <button className="vk-btn" disabled={!!busy || !preview.compiled} onClick={() => void doRender()}>
                Render MP4 {ANIM_OUTPUT_PRESETS[settings.outputPreset].width}×{ANIM_OUTPUT_PRESETS[settings.outputPreset].height}
              </button>
            </div>
            {summary && (summary.temp > 0 || summary.stale > 0 || summary.none > 0) && (
              <p className={styles.warn}>Masih ada {summary.temp} suara sementara, {summary.stale} usang, {summary.none} tanpa suara.</p>
            )}
            {preview.progress && <div className="vk-progress" aria-label={`Progres ${pct}%`}><span style={{ width: `${pct}%` }} /></div>}
            {result && (
              <div className={styles.result}>
                <video src={result.url} controls playsInline className={styles.video} />
                <p className="vk-muted">{result.text}</p>
                <a className="vk-btn" href={result.url}
                  download={directorDownloadFilename(overlaySettings.tag, overlaySettings.headline, episode?.meta.title)}>Unduh MP4</a>
              </div>
            )}
            {episode && (
              <details>
                <summary>Episode JSON</summary>
                <pre className={styles.json}>{JSON.stringify(episode, (k, v) => (k === 'visemes' && typeof v === 'string' ? `${v.slice(0, 24)}… (${v.length})` : v), 2)}</pre>
              </details>
            )}
          </section>

          <section className="vk-card">
            <h2 className={styles.h2}>Log</h2>
            <pre className={styles.log}>{log.join('\n') || '—'}</pre>
          </section>
        </div>
      </div>
    </main>
  );
}
