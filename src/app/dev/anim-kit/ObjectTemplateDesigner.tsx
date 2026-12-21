'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/core/api/client';
import { chatPrompt } from '@/core/anim/director/chat-prompt';
import { extractJson } from '@/core/anim/director/json';
import {
  OBJECT_ANIMATION_MAX_DURATION_SEC, OBJECT_PART_ROLES, OBJECT_PART_SHAPES, OBJECT_RIG_MAX_NODES, OBJECT_TEMPLATE_EXAMPLES,
  OBJECT_TEMPLATE_VERSION, createDefaultObjectRig, findDisconnectedObjectParts, isObjectTemplate, objectAnimationSchema,
  objectPartRole, validateObjectTemplate, type LegacyObjectAnimationKeyframe, type ObjectAnimationChannel,
  type ObjectAnimationClip, type ObjectPart, type ObjectPartRole, type ObjectPartShape, type ObjectRigNode,
  type ObjectRigTrack, type ObjectRigTransform, type ObjectTemplate, type Vec3Tuple,
} from '@/core/anim/object-template';
import { ObjectTemplateStage } from '@/core/anim/object-template-stage';
import { KIT_VERSION } from '@/core/anim/registry';
import {
  createAnimDocument, deleteAnimDocument, listAnimDocuments, updateAnimDocument,
  animLlm, type AnimDocumentDto, type AnimLlmRequestDto,
} from '@/features/anim-studio/api';
import styles from './object-template-designer.module.css';

interface SavedObject { document: AnimDocumentDto<unknown>; template: ObjectTemplate }
type AiMode = 'automatic' | 'manual';
type VectorKey = 'position' | 'rotationDeg' | 'scale';
type AnimationPatch = { name: string } | { loop: boolean }
  | { durationSec: number; keyframes: LegacyObjectAnimationKeyframe[] }
  | { keyframes: LegacyObjectAnimationKeyframe[] }
  | { durationSec: number; rigTracks: ObjectRigTrack[] }
  | { rigTracks: ObjectRigTrack[] };

const AXES = ['X', 'Y', 'Z'] as const;
const errorText = (error: unknown) => error instanceof ApiError || error instanceof Error ? error.message : String(error);
const identityTransform = (): ObjectRigTransform => ({
  translation: [0, 0, 0],
  rotationDeg: [0, 0, 0],
  scale: [1, 1, 1],
});
const emptyTemplate = (): ObjectTemplate => {
  const template = { ...structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing), availableActions: [], animations: [] };
  return { ...template, rig: createDefaultObjectRig(template) };
};

function objectAnimationMessages(template: ObjectTemplate, name: string, description: string): AnimLlmRequestDto['messages'] {
  const rig = template.rig ?? createDefaultObjectRig(template);
  const example = {
    id: 'gerakan_baru',
    name,
    durationSec: 1,
    loop: true,
    format: 'rig',
    rigTracks: [{
      nodeId: 'node_id_dari_rig',
      keyframes: [
        { at: 0, transform: identityTransform() },
        { at: 1, transform: identityTransform() },
      ],
    }],
  };
  const parts = template.parts.map((part) => ({
    id: part.id,
    name: part.name,
    shape: part.shape,
    position: part.position,
    rotationDeg: part.rotationDeg,
    scale: part.scale,
    rigNodeId: rig.nodes.find((node) => node.partIds.includes(part.id))?.id ?? null,
  }));
  const rigNodes = rig.nodes.map(({ id, name: nodeName, parentId, pivot, partIds }) => ({
    id, name: nodeName, parentId, pivot, partIds,
  })) ?? [];
  return [
    {
      role: 'system',
      content: [
        'Buat satu clip animasi keyframe untuk rig hierarkis generik hewan/objek 3D VideoKit. Balas hanya satu objek JSON sesuai contoh:',
        JSON.stringify(example),
        'Tiap rigTrack menggerakkan satu node rig. Transform keyframe adalah delta lokal terhadap pose netral node: translation dalam meter (-2 sampai 2), rotationDeg Euler X/Y/Z dalam derajat (-180 sampai 180), scale sebagai pengali skala awal (0.1 sampai 3). Nilai identitas: translation [0,0,0], rotationDeg [0,0,0], scale [1,1,1].',
        'Gunakan hanya node id yang tercantum pada rig. Pivot adalah posisi node dalam koordinat model pada pose netral; translation/rotation keyframe bekerja lokal pada node. Parent-child berarti transform parent ikut memengaruhi semua turunannya.',
        'Buat minimal 1 track untuk gerakan yang berubah; setiap track minimal 2 keyframe dan maksimal 32. Keyframe pertama at=0, waktu naik ketat, keyframe terakhir tepat durationSec (0.1–15 detik).',
        'Jika loop=true, transform keyframe awal dan akhir tiap track harus sama. Gerakan satu kali seperti melompat memakai loop=false dan berakhir pada pose wajar.',
        'Rotasi kecil dan jelas lebih baik daripada putaran ekstrem. Jangan mengarang node, bagian, atau mengubah model. Jangan menambah field lain.',
        'Hasil hanya satu clip keyframe generik yang bisa diedit pengguna; jangan membuat preset atau JavaScript.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `Template: ${template.species}\nNama gerakan: ${name}\nDeskripsi gerakan: ${description}\nHierarki rig (pivot meter dalam koordinat netral):\n${JSON.stringify(rigNodes, null, 2)}\nBagian dan transform awal:\n${JSON.stringify(parts, null, 2)}`,
    },
  ];
}

function parseObjectAnimationResponse(text: string, template: ObjectTemplate): { ok: true; animation: ObjectAnimationClip } | { ok: false; message: string } {
  const json = extractJson(text);
  if (!json.ok) return { ok: false, message: json.error };
  const result = objectAnimationSchema.safeParse(json.value);
  if (result.success) {
    if (result.data.format === 'rig') {
      const rigIds = new Set((template.rig ?? createDefaultObjectRig(template)).nodes.map((node) => node.id));
      const missing = result.data.rigTracks.find((track) => !rigIds.has(track.nodeId));
      if (missing) return { ok: false, message: `Node rig "${missing.nodeId}" tidak ada pada template.` };
    }
    return { ok: true, animation: result.data };
  }
  return {
    ok: false,
    message: result.error.issues.map((issue) => `${issue.path.join('.') || 'animation'}: ${issue.message}`).join('\n'),
  };
}

function isRigAnimation(animation: ObjectAnimationClip): animation is Extract<ObjectAnimationClip, { format: 'rig' }> {
  return animation.format === 'rig';
}

function nodeIdForPart(partId: string): string {
  return `node_${partId}`.slice(0, 40);
}

function uniqueAnimationId(id: string, animations: readonly ObjectAnimationClip[]): string {
  const used = new Set(animations.map((animation) => animation.id));
  if (!used.has(id)) return id;
  for (let suffix = 2; suffix <= 99; suffix++) {
    const tail = `_${suffix}`;
    const candidate = `${id.slice(0, 40 - tail.length)}${tail}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new Error('Terlalu banyak gerakan dengan id serupa di template ini.');
}

function objectTemplateMessages(name: string, description: string): AnimLlmRequestDto['messages'] {
  return [
    {
      role: 'system',
      content: [
        'Buat satu template karakter hewan atau objek 3D prosedural untuk VideoKit.',
        'Balas hanya satu objek JSON sesuai skema berikut:',
        '{"kind":"object-template","version":1,"species":"kucing","availableActions":[],"animations":[],"parts":[{"id":"body","name":"Badan","role":"body","shape":"capsule","position":[0,0.5,0],"rotationDeg":[0,0,0],"scale":[0.5,0.5,0.5],"color":"#d5a362"}]}',
        'availableActions dan animations harus berupa array kosong; gerakan dibuat terpisah di editor Gerakan Galeri.',
        `role opsional untuk rig: ${OBJECT_PART_ROLES.join(', ')}. Gunakan role body, head, head_detail, empat role kaki, dan tail pada bagian hewan yang sesuai; head_detail mencakup mata, telinga, hidung, dan moncong. Gunakan none untuk aksesori yang tidak perlu bergerak.`,
        `shape hanya boleh: ${OBJECT_PART_SHAPES.join(', ')}.`,
        'Buat 8–24 bagian yang membentuk satu siluet utuh. Semua bagian yang membentuk tubuh harus benar-benar bersentuhan atau sedikit tumpang tindih secara 3D, bukan hanya tampak dekat dari satu sudut. Jangan biarkan kepala, badan, kaki, mata, atau ekor melayang terpisah.',
        'Koordinat dalam meter: +Z menghadap depan, -Z ke belakang, Y ke atas; lantai y=0. Untuk hewan berkaki empat, badan sekitar [0,0.55,0], kepala di atas-depan badan sekitar [0,0.72,0.4] (bukan y=1.0), empat kaki di bawah badan dengan pusat y sekitar 0.25 dan telapak menyentuh lantai, ekor menembus sedikit ke bagian belakang badan.',
        'Mata dan moncong menempel pada sisi depan kepala (+Z); telinga menempel di bagian atas kepala. Pusat mata harus masuk sedikit ke dalam permukaan kepala, begitu juga moncong dan telinga harus overlap dengan kepala.',
        'sphere, box, cone, dan torus memakai sumbu lokal biasa. Sumbu panjang capsule dan cylinder adalah Y lokal; rotation diterapkan setelah scale. Untuk badan capsule horizontal: rotationDeg sekitar [90,0,0], scale Y mengatur panjang badan, scale Z mengatur ketebalan.',
        'position tiap sumbu harus antara -2.5 dan 2.5; rotationDeg antara -180 dan 180; scale tiap sumbu antara 0.05 dan 3; color harus #RRGGBB.',
        'Untuk badan capsule horizontal dengan rotationDeg [90,0,0], scale Z mengatur ketebalan vertikal. Pastikan kepala overlap dengan bagian atas badan: jika badan y=0.55 dengan scale Z sekitar 0.6, pusat kepala biasanya y=0.7–0.78. Kaki harus overlap badan dan ujung bawahnya mencapai y=0.',
        'Sebelum menjawab, periksa batas ukuran 3D tiap bagian setelah skala dan rotasi diterapkan: badan-kepala bersambung, mata/moncong/telinga menempel pada kepala, semua kaki bersambung ke badan dan mencapai lantai, ekor masuk ke badan. Jika dua batas tidak berpotongan, ubah posisi sampai bersambung.',
        'ID bagian unik: huruf kecil, angka, underscore, diawali huruf. Jangan sertakan JavaScript, markdown, properti tambahan, atau teks di luar JSON.',
      ].join('\n'),
    },
    { role: 'user', content: `Nama template: ${name}\nDeskripsi bentuk: ${description}` },
  ];
}

function parseTemplateResponse(text: string): { ok: true; template: ObjectTemplate } | { ok: false; message: string } {
  const json = extractJson(text);
  if (!json.ok) return { ok: false, message: json.error };
  const result = validateObjectTemplate(json.value);
  if (!result.ok) {
    return { ok: false, message: result.issues.map((issue) => `${issue.path || 'template'}: ${issue.message}`).join('\n') };
  }
  return { ok: true, template: { ...result.value, availableActions: [], animations: [] } };
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    throw new Error('Prompt tidak bisa disalin. Pilih teks prompt lalu salin secara manual.');
  }
}

export default function ObjectTemplateDesigner() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<ObjectTemplateStage | null>(null);
  const angleRef = useRef(0);
  const previewRef = useRef<{ animationId: string; startedAt: number; durationSec: number; loop: boolean } | null>(null);
  const [template, setTemplate] = useState<ObjectTemplate>(emptyTemplate);
  const [name, setName] = useState('Kucing');
  const [description, setDescription] = useState('');
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedObject[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [aiMode, setAiMode] = useState<AiMode>('automatic');
  const [animationMode, setAnimationMode] = useState<AiMode>('automatic');
  const [busy, setBusy] = useState(false);
  const [animationBusy, setAnimationBusy] = useState(false);
  const [manualPrompt, setManualPrompt] = useState('');
  const [manualAnswer, setManualAnswer] = useState('');
  const [animationName, setAnimationName] = useState('Gerakan baru');
  const [animationDescription, setAnimationDescription] = useState('');
  const [animationPrompt, setAnimationPrompt] = useState('');
  const [animationAnswer, setAnimationAnswer] = useState('');
  const [selectedPartId, setSelectedPartId] = useState(template.parts[0]?.id ?? '');
  const [selectedRigNodeId, setSelectedRigNodeId] = useState('root');
  const [rigNodeToAdd, setRigNodeToAdd] = useState('node_bone');
  const [rigTrackToAdd, setRigTrackToAdd] = useState('');
  const [angle, setAngle] = useState(0);
  const [previewAnimationId, setPreviewAnimationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [animationError, setAnimationError] = useState<string | null>(null);
  const [animationMessage, setAnimationMessage] = useState<string | null>(null);
  const stopPreview = () => {
    previewRef.current = null;
    setPreviewAnimationId(null);
  };

  useEffect(() => {
    const stage = new ObjectTemplateStage(canvasRef.current!, 'toy');
    stageRef.current = stage;
    let raf = 0;
    const draw = () => {
      const preview = previewRef.current;
      const elapsed = preview ? (performance.now() - preview.startedAt) / 1000 : 0;
      if (preview && !preview.loop && elapsed >= preview.durationSec) {
        previewRef.current = null;
        setPreviewAnimationId(null);
        stage.render(angleRef.current);
      } else {
        stage.render(angleRef.current, preview?.animationId, elapsed);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    const preview = previewRef.current;
    if (preview && preview.animationId === previewAnimationId) preview.startedAt = performance.now();
  }, [previewAnimationId]);

  useEffect(() => { stageRef.current?.load(template); }, [template]);
  useEffect(() => { angleRef.current = angle; }, [angle]);
  useEffect(() => {
    let active = true;
    listAnimDocuments<unknown>('characters', true)
      .then(({ items }) => {
        if (!active) return;
        const objects: SavedObject[] = [];
        const invalid: string[] = [];
        for (const document of items) {
          if (!isObjectTemplate(document.doc)) continue;
          const parsed = validateObjectTemplate(document.doc);
          if (parsed.ok) objects.push({ document, template: parsed.value });
          else invalid.push(document.name);
        }
        setSaved(objects);
        if (invalid.length) setError(`Template objek tidak valid: ${invalid.join(', ')}`);
      })
      .catch((e: unknown) => { if (active) setError(`Koleksi template gagal dimuat: ${errorText(e)}`); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const applyTemplate = (value: ObjectTemplate, status: string) => {
    stopPreview();
    const normalized = { ...value, rig: value.rig ?? createDefaultObjectRig(value) };
    setTemplate(normalized);
    setSelectedPartId(value.parts[0]?.id ?? '');
    setSelectedRigNodeId(normalized.rig.nodes[0]?.id ?? 'root');
    setDocumentId(null);
    setManualPrompt('');
    setManualAnswer('');
    setAnimationDescription('');
    setAnimationPrompt('');
    setAnimationAnswer('');
    setAnimationError(null);
    setAnimationMessage(null);
    setError(null);
    setMessage(status);
  };

  const generateAutomatically = async () => {
    if (!name.trim() || !description.trim()) {
      setError('Isi nama template dan deskripsi bentuk sebelum membuat prompt.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const base = objectTemplateMessages(name.trim(), description.trim());
    let messages = base;
    try {
      for (let attempt = 0; attempt <= 2; attempt++) {
        const response = await animLlm({
          role: 'character',
          task: 'object-template',
          messages,
          response_format: { type: 'json_object' },
          max_tokens: 3000,
          temperature: 0.4,
        });
        const parsed = parseTemplateResponse(response.content);
        const disconnected = parsed.ok ? findDisconnectedObjectParts(parsed.template) : [];
        if (parsed.ok && disconnected.length === 0) {
          applyTemplate(parsed.template, `Template dibuat oleh ${response.model}; periksa komposisinya sebelum disimpan.`);
          return;
        }
        const issue = parsed.ok
          ? `Bagian tidak tersambung secara 3D: ${disconnected.join(', ')}. Atur ulang posisi bagian tersebut agar batas geometri saling berpotongan.`
          : parsed.message;
        if (attempt === 2) throw new Error(`AI belum menghasilkan komposisi tersambung setelah 3 percobaan:\n${issue}`);
        messages = [
          ...messages,
          { role: 'assistant', content: response.content },
          { role: 'user', content: `Perbaiki JSON. Masalah:\n${issue}\nJangan hanya mengganti teks; geser posisi bagian yang terpisah sampai semua bagian tubuh tersambung. Balas hanya objek JSON yang sudah diperbaiki.` },
        ];
      }
    } catch (e) {
      setError(`Pembuatan template otomatis gagal: ${errorText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const prepareManualPrompt = async () => {
    if (!name.trim() || !description.trim()) {
      setError('Isi nama template dan deskripsi bentuk sebelum membuat prompt.');
      return;
    }
    const prompt = chatPrompt(objectTemplateMessages(name.trim(), description.trim())).full;
    setManualPrompt(prompt);
    setManualAnswer('');
    setError(null);
    try {
      await copyText(prompt);
      setMessage('Prompt disalin. Jalankan di chat AI lalu tempel jawaban JSON di bawah.');
    } catch (e) {
      setMessage(errorText(e));
    }
  };

  const useManualAnswer = () => {
    const parsed = parseTemplateResponse(manualAnswer);
    if (!parsed.ok) { setError(`Jawaban AI tidak valid:\n${parsed.message}`); return; }
    applyTemplate(parsed.template, 'Template dari AI dimuat. Periksa dan atur bagian sebelum menyimpan.');
  };

  const appendAnimation = (animation: ObjectAnimationClip) => {
    const savedAnimation = { ...animation, id: uniqueAnimationId(animation.id, template.animations) };
    setTemplate((current) => ({
      ...current,
      availableActions: [],
      animations: [...current.animations, savedAnimation],
    }));
    setAnimationName('Gerakan baru');
    setAnimationDescription('');
    setAnimationPrompt('');
    setAnimationAnswer('');
    setAnimationError(null);
    setAnimationMessage(`Gerakan “${savedAnimation.name}” ditambahkan. Klik Pratinjau, lalu simpan template.`);
  };

  const generateAnimationAutomatically = async () => {
    if (!animationName.trim() || !animationDescription.trim()) {
      setAnimationError('Isi nama dan deskripsi gerakan sebelum meminta AI membuat animasi.');
      return;
    }
    setAnimationBusy(true);
    setAnimationError(null);
    setAnimationMessage(null);
    try {
      const response = await animLlm({
        role: 'character',
        task: 'object-animation',
        messages: objectAnimationMessages(template, animationName.trim(), animationDescription.trim()),
        response_format: { type: 'json_object' },
        max_tokens: 7000,
        temperature: 0.4,
      });
      const parsed = parseObjectAnimationResponse(response.content, template);
      if (!parsed.ok) throw new Error(`Jawaban AI bukan clip animasi yang valid:\n${parsed.message}`);
      appendAnimation(parsed.animation);
    } catch (e) {
      setAnimationError(`Pembuatan gerakan otomatis gagal: ${errorText(e)}`);
    } finally {
      setAnimationBusy(false);
    }
  };

  const prepareAnimationPrompt = async () => {
    if (!animationName.trim() || !animationDescription.trim()) {
      setAnimationError('Isi nama dan deskripsi gerakan sebelum membuat prompt.');
      return;
    }
    const prompt = chatPrompt(objectAnimationMessages(template, animationName.trim(), animationDescription.trim())).full;
    setAnimationPrompt(prompt);
    setAnimationAnswer('');
    setAnimationError(null);
    try {
      await copyText(prompt);
      setAnimationMessage('Prompt gerakan disalin. Jalankan di chat AI lalu tempel JSON di bawah.');
    } catch (e) {
      setAnimationMessage(errorText(e));
    }
  };

  const useManualAnimationAnswer = () => {
    const parsed = parseObjectAnimationResponse(animationAnswer, template);
    if (!parsed.ok) {
      setAnimationError(`Jawaban AI tidak valid:\n${parsed.message}`);
      return;
    }
    appendAnimation(parsed.animation);
  };

  const save = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) { setError('Nama template wajib diisi.'); return; }
    const parsed = validateObjectTemplate(template);
    if (!parsed.ok) {
      setError(parsed.issues.map((issue) => `${issue.path || 'template'}: ${issue.message}`).join('\n'));
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    const body = { name: trimmedName, schema_version: OBJECT_TEMPLATE_VERSION, kit_version: KIT_VERSION, doc: parsed.value };
    try {
      const document = documentId
        ? await updateAnimDocument('characters', documentId, body)
        : await createAnimDocument('characters', body);
      setSaved((current) => [
        { document, template: parsed.value },
        ...current.filter((item) => item.document.id !== document.id),
      ]);
      setDocumentId(document.id);
      setMessage(`Template “${trimmedName}” tersimpan.`);
    } catch (e) {
      setError(`Template gagal disimpan: ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const loadSaved = (id: string) => {
    const item = saved.find((entry) => entry.document.id === id);
    if (!item) return;
    stopPreview();
    setTemplate(structuredClone(item.template));
    setSelectedPartId(item.template.parts[0]?.id ?? '');
    setSelectedRigNodeId(item.template.rig?.nodes[0]?.id ?? 'root');
    setName(item.document.name);
    setDocumentId(item.document.id);
    setAnimationPrompt('');
    setAnimationAnswer('');
    setAnimationError(null);
    setAnimationMessage(null);
    setError(null);
    setMessage(`Template “${item.document.name}” dimuat.`);
  };

  const startNew = () => {
    setName('Kucing');
    setDescription('');
    applyTemplate(emptyTemplate(), 'Template baru dimulai dari contoh kucing.');
  };

  const removeSaved = async () => {
    if (!documentId) return;
    const item = saved.find((entry) => entry.document.id === documentId);
    if (!item || !window.confirm(`Hapus template “${item.document.name}”?`)) return;
    setSaving(true);
    setError(null);
    try {
      await deleteAnimDocument('characters', documentId);
      setSaved((current) => current.filter((entry) => entry.document.id !== documentId));
      setDocumentId(null);
      startNew();
      setMessage(`Template “${item.document.name}” dihapus.`);
    } catch (e) {
      setError(`Template gagal dihapus: ${errorText(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const selectedPart = template.parts.find((part) => part.id === selectedPartId);
  const disconnectedParts = findDisconnectedObjectParts(template);
  const rigNodes = template.rig?.nodes ?? createDefaultObjectRig(template).nodes;
  const selectedRigNode = rigNodes.find((node) => node.id === selectedRigNodeId) ?? rigNodes[0];
  const forbiddenParents = new Set<string>();
  if (selectedRigNode) {
    const pending = [selectedRigNode.id];
    while (pending.length) {
      const currentId = pending.pop()!;
      forbiddenParents.add(currentId);
      pending.push(...rigNodes.filter((node) => node.parentId === currentId).map((node) => node.id));
    }
  }
  const updatePart = (id: string, patch: Partial<ObjectPart>) => {
    setTemplate((current) => ({
      ...current,
      parts: current.parts.map((part) => part.id === id ? { ...part, ...patch } : part),
    }));
  };
  const togglePreview = (animation: ObjectAnimationClip) => {
    if (previewAnimationId === animation.id) {
      stopPreview();
      return;
    }
    previewRef.current = {
      animationId: animation.id,
      startedAt: 0,
      durationSec: animation.durationSec,
      loop: animation.loop,
    };
    setPreviewAnimationId(animation.id);
  };
  const updateAnimation = (animationId: string, patch: AnimationPatch) => {
    setTemplate((current) => ({
      ...current,
      animations: current.animations.map((animation) => {
        if (animation.id !== animationId) return animation;
        if ('rigTracks' in patch) return isRigAnimation(animation) ? { ...animation, ...patch } : animation;
        if ('keyframes' in patch) return isRigAnimation(animation) ? animation : { ...animation, ...patch };
        return { ...animation, ...patch };
      }),
    }));
  };
  const setAnimationLoop = (animation: ObjectAnimationClip, loop: boolean) => {
    if (!loop || !isRigAnimation(animation)) {
      updateAnimation(animation.id, { loop });
      return;
    }
    const rigTracks = animation.rigTracks.map((track) => {
      const keyframes = track.keyframes.map((keyframe) => structuredClone(keyframe));
      keyframes[keyframes.length - 1]!.transform = structuredClone(keyframes[0]!.transform);
      return { ...track, keyframes };
    });
    updateAnimation(animation.id, { loop, rigTracks });
  };
  const updateKeyframeTime = (animation: ObjectAnimationClip, index: number, rawTime: number) => {
    if (!Number.isFinite(rawTime) || index === 0 || isRigAnimation(animation)) return;
    const keyframes = animation.keyframes.map((keyframe) => structuredClone(keyframe));
    const min = keyframes[index - 1]!.at + 0.01;
    const isLast = index === keyframes.length - 1;
    const max = isLast ? OBJECT_ANIMATION_MAX_DURATION_SEC : keyframes[index + 1]!.at - 0.01;
    const at = Math.max(min, Math.min(max, rawTime));
    keyframes[index]!.at = at;
    updateAnimation(animation.id, { keyframes, ...(isLast ? { durationSec: at } : {}) });
  };
  const updateAnimationDuration = (animation: ObjectAnimationClip, rawDuration: number) => {
    if (!Number.isFinite(rawDuration)) return;
    if (isRigAnimation(animation)) {
      const minDuration = Math.max(...animation.rigTracks.map((track) => track.keyframes.at(-2)!.at + 0.01));
      const durationSec = Math.max(minDuration, Math.min(OBJECT_ANIMATION_MAX_DURATION_SEC, rawDuration));
      const rigTracks = animation.rigTracks.map((track) => {
        const keyframes = track.keyframes.map((keyframe) => structuredClone(keyframe));
        keyframes[keyframes.length - 1]!.at = durationSec;
        return { ...track, keyframes };
      });
      updateAnimation(animation.id, { durationSec, rigTracks });
      return;
    }
    const keyframes = animation.keyframes.map((keyframe) => structuredClone(keyframe));
    const lastIndex = keyframes.length - 1;
    const min = keyframes[lastIndex - 1]!.at + 0.01;
    const durationSec = Math.max(min, Math.min(OBJECT_ANIMATION_MAX_DURATION_SEC, rawDuration));
    keyframes[lastIndex]!.at = durationSec;
    updateAnimation(animation.id, { durationSec, keyframes });
  };
  const updateKeyframeRotation = (
    animation: ObjectAnimationClip, frameIndex: number, channel: ObjectAnimationChannel, axis: number, value: number,
  ) => {
    if (!Number.isFinite(value) || isRigAnimation(animation)) return;
    const keyframes = animation.keyframes.map((keyframe) => structuredClone(keyframe));
    keyframes[frameIndex]!.pose.rotations[channel][axis] = value;
    updateAnimation(animation.id, { keyframes });
  };
  const updateKeyframeLift = (animation: ObjectAnimationClip, frameIndex: number, value: number) => {
    if (!Number.isFinite(value) || isRigAnimation(animation)) return;
    const keyframes = animation.keyframes.map((keyframe) => structuredClone(keyframe));
    keyframes[frameIndex]!.pose.bodyLift = Math.max(-0.5, Math.min(2, value));
    updateAnimation(animation.id, { keyframes });
  };
  const addKeyframe = (animation: ObjectAnimationClip) => {
    if (isRigAnimation(animation)) return;
    if (animation.keyframes.length >= 32) return;
    const durationSec = Math.min(OBJECT_ANIMATION_MAX_DURATION_SEC, animation.durationSec + 0.5);
    if (durationSec <= animation.durationSec) return;
    const last = animation.keyframes.at(-1)!;
    updateAnimation(animation.id, {
      durationSec,
      keyframes: [...animation.keyframes, { at: durationSec, pose: structuredClone(last.pose) }],
    });
  };
  const removeKeyframe = (animation: ObjectAnimationClip, frameIndex: number) => {
    if (isRigAnimation(animation)) return;
    if (animation.keyframes.length <= 2 || frameIndex === 0) return;
    const keyframes = animation.keyframes.filter((_, index) => index !== frameIndex);
    const durationSec = frameIndex === animation.keyframes.length - 1
      ? keyframes.at(-1)!.at
      : animation.durationSec;
    updateAnimation(animation.id, { keyframes, durationSec });
  };
  const removeAnimation = (animationId: string) => {
    if (previewAnimationId === animationId) stopPreview();
    setTemplate((current) => ({
      ...current,
      animations: current.animations.filter((animation) => animation.id !== animationId),
    }));
  };
  const updateVector = (id: string, key: VectorKey, axis: number, value: number) => {
    if (!Number.isFinite(value)) return;
    setTemplate((current) => ({
      ...current,
      parts: current.parts.map((part) => {
        if (part.id !== id) return part;
        const next = [...part[key]] as Vec3Tuple;
        next[axis] = value;
        if (key === 'position') return { ...part, position: next };
        if (key === 'rotationDeg') return { ...part, rotationDeg: next };
        return { ...part, scale: next };
      }),
    }));
  };
  const updateRigNode = (nodeId: string, patch: Partial<ObjectRigNode>) => {
    setTemplate((current) => {
      const rig = current.rig ?? createDefaultObjectRig(current);
      return { ...current, rig: { nodes: rig.nodes.map((node) => node.id === nodeId ? { ...node, ...patch } : node) } };
    });
  };
  const updateRigNodePivot = (node: ObjectRigNode, axis: number, value: number) => {
    if (!Number.isFinite(value)) return;
    const pivot = [...node.pivot] as Vec3Tuple;
    pivot[axis] = value;
    updateRigNode(node.id, { pivot });
  };
  const setPartBinding = (nodeId: string, partId: string, bound: boolean) => {
    setTemplate((current) => {
      const rig = current.rig ?? createDefaultObjectRig(current);
      return {
        ...current,
        rig: {
          nodes: rig.nodes.map((node) => {
            const partIds = node.partIds.filter((id) => id !== partId);
            return {
              ...node,
              partIds: bound && node.id === nodeId ? [...partIds, partId] : partIds,
            };
          }),
        },
      };
    });
  };
  const addRigNode = () => {
    if (!template.rig || template.rig.nodes.length >= OBJECT_RIG_MAX_NODES) return;
    const used = new Set(template.rig.nodes.map((node) => node.id));
    const baseId = rigNodeToAdd.toLowerCase().trim().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '');
    const safeBase = baseId || 'node';
    let id = safeBase.slice(0, 40);
    for (let suffix = 2; used.has(id); suffix++) {
      const ending = `_${suffix}`;
      id = `${safeBase.slice(0, 40 - ending.length)}${ending}`;
    }
    const pivot = selectedPart ? [...selectedPart.position] as Vec3Tuple : [0, 0, 0] as Vec3Tuple;
    const parentId = selectedRigNode?.id === id ? 'root' : selectedRigNode?.id ?? 'root';
    setTemplate((current) => {
      const rig = current.rig ?? createDefaultObjectRig(current);
      return { ...current, rig: { nodes: [...rig.nodes, { id, name: rigNodeToAdd.trim() || id, parentId, pivot, partIds: [] }] } };
    });
    setSelectedRigNodeId(id);
    setRigNodeToAdd('node_baru');
  };
  const removeRigNode = (nodeId: string) => {
    const node = rigNodes.find((candidate) => candidate.id === nodeId);
    if (!node || nodeId === 'root') return;
    if (template.animations.some((animation) => isRigAnimation(animation)
      && animation.rigTracks.length === 1 && animation.rigTracks[0]!.nodeId === nodeId)) return;
    setTemplate((current) => {
      const rig = current.rig ?? createDefaultObjectRig(current);
      const parentId = node.parentId ?? 'root';
      const removedParts = new Set(node.partIds);
      const nodes = rig.nodes.filter((candidate) => candidate.id !== nodeId).map((candidate) => ({
        ...candidate,
        parentId: candidate.parentId === nodeId ? parentId : candidate.parentId,
        partIds: candidate.id === parentId
          ? [...new Set([...candidate.partIds, ...removedParts])]
          : candidate.partIds,
      }));
      const animations = current.animations.map((animation) => isRigAnimation(animation)
        ? { ...animation, rigTracks: animation.rigTracks.filter((track) => track.nodeId !== nodeId) }
        : animation);
      return { ...current, rig: { nodes }, animations };
    });
    setSelectedRigNodeId(node.parentId ?? 'root');
  };
  const updateRigTrackTransform = (
    animation: Extract<ObjectAnimationClip, { format: 'rig' }>,
    trackIndex: number,
    frameIndex: number,
    key: keyof ObjectRigTransform,
    axis: number,
    value: number,
  ) => {
    if (!Number.isFinite(value)) return;
    const rigTracks = animation.rigTracks.map((track) => structuredClone(track));
    const vector = rigTracks[trackIndex]!.keyframes[frameIndex]!.transform[key] as Vec3Tuple;
    vector[axis] = value;
    if (animation.loop && (frameIndex === 0 || frameIndex === rigTracks[trackIndex]!.keyframes.length - 1)) {
      const frames = rigTracks[trackIndex]!.keyframes;
      frames[frameIndex === 0 ? frames.length - 1 : 0]!.transform = structuredClone(frames[frameIndex]!.transform);
    }
    updateAnimation(animation.id, { rigTracks });
  };
  const updateRigTrackTime = (
    animation: Extract<ObjectAnimationClip, { format: 'rig' }>, trackIndex: number, frameIndex: number, rawTime: number,
  ) => {
    if (!Number.isFinite(rawTime)) return;
    const rigTracks = animation.rigTracks.map((track) => structuredClone(track));
    const frames = rigTracks[trackIndex]!.keyframes;
    if (frameIndex === 0 || frameIndex === frames.length - 1) return;
    frames[frameIndex]!.at = Math.max(frames[frameIndex - 1]!.at + 0.01, Math.min(frames[frameIndex + 1]!.at - 0.01, rawTime));
    updateAnimation(animation.id, { rigTracks });
  };
  const addRigTrack = (animation: Extract<ObjectAnimationClip, { format: 'rig' }>, nodeId: string) => {
    if (!nodeId || animation.rigTracks.some((track) => track.nodeId === nodeId) || animation.rigTracks.length >= OBJECT_RIG_MAX_NODES) return;
    updateAnimation(animation.id, {
      rigTracks: [...animation.rigTracks, {
        nodeId,
        keyframes: [
          { at: 0, transform: identityTransform() },
          { at: animation.durationSec, transform: identityTransform() },
        ],
      }],
    });
  };
  const removeRigTrack = (animation: Extract<ObjectAnimationClip, { format: 'rig' }>, trackIndex: number) => {
    if (animation.rigTracks.length <= 1) return;
    updateAnimation(animation.id, { rigTracks: animation.rigTracks.filter((_, index) => index !== trackIndex) });
  };
  const addRigKeyframe = (animation: Extract<ObjectAnimationClip, { format: 'rig' }>) => {
    if (animation.rigTracks.some((track) => track.keyframes.length >= 32)) return;
    const durationSec = Math.min(OBJECT_ANIMATION_MAX_DURATION_SEC, animation.durationSec + 0.5);
    if (durationSec <= animation.durationSec) return;
    const rigTracks = animation.rigTracks.map((track) => {
      const last = track.keyframes.at(-1)!;
      return { ...track, keyframes: [...track.keyframes, { at: durationSec, transform: structuredClone(last.transform) }] };
    });
    updateAnimation(animation.id, { durationSec, rigTracks });
  };
  const removeRigKeyframe = (
    animation: Extract<ObjectAnimationClip, { format: 'rig' }>, trackIndex: number, frameIndex: number,
  ) => {
    const rigTracks = animation.rigTracks.map((track) => structuredClone(track));
    const frames = rigTracks[trackIndex]!.keyframes;
    if (frames.length <= 2 || frameIndex === 0 || frameIndex === frames.length - 1) return;
    frames.splice(frameIndex, 1);
    updateAnimation(animation.id, { rigTracks });
  };
  const addPart = () => {
    const taken = new Set(template.parts.map((part) => part.id));
    let n = template.parts.length + 1;
    while (taken.has(`part_${n}`)) n++;
    const next: ObjectPart = {
      id: `part_${n}`, name: `Bagian ${n}`, shape: 'sphere', position: [0, 0.8, 0],
      rotationDeg: [0, 0, 0], scale: [0.2, 0.2, 0.2], color: '#d5a362',
    };
    const nodeIds = new Set(rigNodes.map((candidate) => candidate.id));
    const baseNodeId = nodeIdForPart(next.id);
    let nodeId = baseNodeId;
    for (let suffix = 2; nodeIds.has(nodeId); suffix++) nodeId = `${baseNodeId.slice(0, 36)}_${suffix}`;
    const node: ObjectRigNode = {
      id: nodeId, name: next.name, parentId: selectedRigNodeId,
      pivot: [...next.position], partIds: [next.id],
    };
    setTemplate((current) => {
      const rig = current.rig ?? createDefaultObjectRig(current);
      return { ...current, parts: [...current.parts, next], rig: { nodes: [...rig.nodes, node] } };
    });
    setSelectedPartId(next.id);
    setSelectedRigNodeId(node.id);
  };
  const removePart = (partId: string) => {
    const next = template.parts.filter((part) => part.id !== partId);
    if (!next.length) return;
    setTemplate((current) => {
      const rig = current.rig ?? createDefaultObjectRig(current);
      return {
        ...current,
        parts: next,
        rig: { nodes: rig.nodes.map((node) => ({ ...node, partIds: node.partIds.filter((id) => id !== partId) })) },
      };
    });
    setSelectedPartId(next[0]!.id);
  };

  return (
    <div className={styles.layout}>
      <section className={`vk-card ${styles.previewCard}`}>
        <canvas ref={canvasRef} width={600} height={600} className={styles.preview} aria-label="Pratinjau template objek 3D" />
        {disconnectedParts.length > 0 && (
          <p className={styles.error} role="status">
            Bagian belum tersambung secara 3D: {disconnectedParts.join(', ')}. Atur posisi bagian tersebut hingga menempel pada badan atau bagian terkait.
          </p>
        )}
        <label className={styles.angle}>Putar pratinjau · {angle}°
          <input type="range" min={-180} max={180} step={1} value={angle} onChange={(e) => setAngle(Number(e.target.value))} />
        </label>
      </section>

      <div className={styles.side}>
        <section className="vk-card">
          <div className={styles.header}>
            <div>
              <h2 className={styles.heading}>Desainer objek 3D</h2>
              <p className="vk-muted">AI menghasilkan data JSON dari mesh dasar Three.js—bukan GLB atau JavaScript yang dijalankan. Atur komposisi, lalu simpan sebagai template Galeri.</p>
            </div>
            <a className="vk-btn vk-btn-ghost" href="/dev/anim-kit/">Kembali ke Galeri</a>
          </div>
          <div className={styles.form}>
            <label>Nama template
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>Deskripsi hewan / objek
              <textarea rows={3} value={description} maxLength={500}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="mis. kucing oranye gemuk, telinga runcing, ekor panjang, mata hijau" />
            </label>
            <label>Mode AI
              <select value={aiMode} onChange={(e) => setAiMode(e.target.value as AiMode)}>
                <option value="automatic">Otomatis · lewat API</option>
                <option value="manual">Manual · salin prompt dan tempel JSON</option>
              </select>
            </label>
          </div>
          {aiMode === 'automatic'
            ? <button className="vk-btn" disabled={busy || saving} onClick={() => void generateAutomatically()}>{busy ? 'Membuat template…' : 'Generate dengan AI'}</button>
            : <button className="vk-btn" disabled={busy || saving} onClick={() => void prepareManualPrompt()}>Buat prompt manual</button>}
          {manualPrompt && aiMode === 'manual' && (
            <div className={styles.manual}>
              <button className="vk-btn vk-btn-ghost" onClick={() => void copyText(manualPrompt).then(() => setMessage('Prompt disalin.')).catch((e: unknown) => setError(errorText(e)))}>Salin prompt</button>
              <details>
                <summary>Lihat prompt</summary>
                <pre className={styles.code}>{manualPrompt}</pre>
              </details>
              <label>Tempel jawaban AI
                <textarea rows={8} value={manualAnswer} onChange={(e) => setManualAnswer(e.target.value)} />
              </label>
              <button className="vk-btn" disabled={!manualAnswer.trim()} onClick={useManualAnswer}>Pakai jawaban JSON</button>
            </div>
          )}
          {error && <pre className={styles.error} role="alert">{error}</pre>}
          {message && <p className="vk-muted" role="status">{message}</p>}
        </section>

        <section className="vk-card">
          <h2 className={styles.heading}>Template &amp; komposisi</h2>
          <div className={styles.row}>
            <label className={styles.savedSelect}>Template tersimpan
              <select value={documentId ?? ''} disabled={loading || saving} onChange={(e) => e.target.value ? loadSaved(e.target.value) : startNew()}>
                <option value="">{loading ? 'Memuat…' : 'Template baru'}</option>
                {saved.map((item) => <option key={item.document.id} value={item.document.id}>{item.document.name}</option>)}
              </select>
            </label>
            <button className="vk-btn vk-btn-ghost" disabled={saving} onClick={startNew}>Baru</button>
            <button className="vk-btn" disabled={saving || !name.trim()} onClick={() => void save()}>{saving ? 'Menyimpan…' : documentId ? 'Simpan perubahan' : 'Simpan template'}</button>
            {documentId && <button className="vk-btn vk-btn-ghost" disabled={saving} onClick={() => void removeSaved()}>Hapus</button>}
          </div>
          <div className={styles.form}>
            <label>Jenis objek
              <input value={template.species} maxLength={40} onChange={(e) => setTemplate((current) => ({ ...current, species: e.target.value }))} />
            </label>
            <label>Mulai dari contoh
              <select value="" onChange={(e) => {
                const key = e.target.value as keyof typeof OBJECT_TEMPLATE_EXAMPLES;
                if (!key) return;
                setName(key[0]!.toUpperCase() + key.slice(1));
                applyTemplate({
                  ...structuredClone(OBJECT_TEMPLATE_EXAMPLES[key]),
                  availableActions: [],
                  animations: [],
                }, `Contoh ${key} dimuat.`);
              }}>
                <option value="">Pilih contoh…</option>
                <option value="kucing">Kucing</option>
                <option value="anjing">Anjing</option>
              </select>
            </label>
          </div>
          <section className={styles.actions} aria-label="Rig hierarkis">
            <h3 className={styles.actionHeading}>Rig hierarkis ({rigNodes.length}/{OBJECT_RIG_MAX_NODES})</h3>
            <p className="vk-muted">Node memakai pivot dan parent. Gerakan parent ikut memengaruhi turunannya; bagian mesh dapat dipindah antar-node.</p>
            <div className={styles.row}>
              <label className={styles.savedSelect}>Node terpilih
                <select value={selectedRigNode?.id ?? ''} onChange={(e) => setSelectedRigNodeId(e.target.value)}>
                  {rigNodes.map((node) => <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
                </select>
              </label>
              <label>Nama node baru
                <input value={rigNodeToAdd} maxLength={40} onChange={(e) => setRigNodeToAdd(e.target.value)} />
              </label>
              <button className="vk-btn vk-btn-ghost" disabled={rigNodes.length >= OBJECT_RIG_MAX_NODES || !rigNodeToAdd.trim()} onClick={addRigNode}>+ Tambah node</button>
              {selectedRigNode && selectedRigNode.id !== 'root' && (
                <button className="vk-btn vk-btn-ghost" disabled={template.animations.some((animation) => isRigAnimation(animation)
                  && animation.rigTracks.length === 1 && animation.rigTracks[0]!.nodeId === selectedRigNode.id)}
                onClick={() => removeRigNode(selectedRigNode.id)}>Hapus node</button>
              )}
            </div>
            {selectedRigNode && (
              <>
                <div className={styles.form}>
                  <label>Nama
                    <input value={selectedRigNode.name} maxLength={40} onChange={(e) => updateRigNode(selectedRigNode.id, { name: e.target.value })} />
                  </label>
                  <label>Parent
                    <select value={selectedRigNode.parentId ?? ''} disabled={selectedRigNode.id === 'root'}
                      onChange={(e) => updateRigNode(selectedRigNode.id, { parentId: e.target.value || null })}>
                      <option value="">Root</option>
                      {rigNodes.filter((node) => !forbiddenParents.has(node.id) && node.id !== selectedRigNode.id)
                        .map((node) => <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
                    </select>
                  </label>
                </div>
                <fieldset className={styles.vector}>
                  <legend>Pivot netral · koordinat model (meter)</legend>
                  {AXES.map((axis, index) => (
                    <label key={axis}>{axis}
                      <input type="number" min={-2.5} max={2.5} step={0.05} value={selectedRigNode.pivot[index]}
                        onChange={(e) => updateRigNodePivot(selectedRigNode, index, e.currentTarget.valueAsNumber)} />
                    </label>
                  ))}
                </fieldset>
                <details>
                  <summary>Bagian mesh yang diikat ({selectedRigNode.partIds.length})</summary>
                  <div className={styles.rigBindings}>
                    {template.parts.map((part) => (
                      <label key={part.id}>
                        <input type="checkbox" checked={selectedRigNode.partIds.includes(part.id)}
                          onChange={(e) => setPartBinding(selectedRigNode.id, part.id, e.target.checked)} />
                        {part.name} · {part.id}
                      </label>
                    ))}
                  </div>
                </details>
              </>
            )}
          </section>
          <section className={styles.actions} aria-label="Gerakan animasi template">
            <h3 className={styles.actionHeading}>Gerakan animasi ({template.animations.length}/20)</h3>
            <p className="vk-muted">Buat clip untuk node rig dengan AI otomatis atau prompt manual. Preview dan keyframe dapat diedit; Director Lab hanya memilih clip tersimpan.</p>
            <div className={styles.form}>
              <label>Nama gerakan
                <input value={animationName} maxLength={40} onChange={(e) => setAnimationName(e.target.value)} />
              </label>
              <label>Deskripsi gerakan
                <textarea rows={2} maxLength={500} value={animationDescription} onChange={(e) => setAnimationDescription(e.target.value)}
                  placeholder="mis. kucing berjalan santai, kaki bergerak bergantian dan ekor bergoyang" />
              </label>
              <label>Cara membuat gerakan
                <select value={animationMode} onChange={(e) => setAnimationMode(e.target.value as AiMode)}>
                  <option value="automatic">Otomatis · lewat API</option>
                  <option value="manual">Manual · salin prompt</option>
                </select>
              </label>
            </div>
            {animationMode === 'automatic'
              ? <button className="vk-btn" disabled={animationBusy || saving || template.animations.length >= 20}
                onClick={() => void generateAnimationAutomatically()}>
                {animationBusy ? 'Membuat gerakan…' : 'Buat gerakan otomatis'}
              </button>
              : <button className="vk-btn" disabled={animationBusy || saving || template.animations.length >= 20}
                onClick={() => void prepareAnimationPrompt()}>Buat prompt gerakan manual</button>}
            {animationPrompt && animationMode === 'manual' && (
              <div className={styles.manual}>
                <button className="vk-btn vk-btn-ghost" onClick={() => void copyText(animationPrompt).then(() => setAnimationMessage('Prompt disalin.')).catch((e: unknown) => setAnimationError(errorText(e)))}>
                  Salin prompt gerakan
                </button>
                <details>
                  <summary>Lihat prompt</summary>
                  <pre className={styles.code}>{animationPrompt}</pre>
                </details>
                <label>Tempel JSON gerakan dari AI
                  <textarea rows={8} value={animationAnswer} onChange={(e) => setAnimationAnswer(e.target.value)} />
                </label>
                <button className="vk-btn" disabled={!animationAnswer.trim() || template.animations.length >= 20}
                  onClick={useManualAnimationAnswer}>Pakai JSON gerakan</button>
              </div>
            )}
            {animationError && <pre className={styles.error} role="alert">{animationError}</pre>}
            {animationMessage && <p className="vk-muted" role="status">{animationMessage}</p>}
            {!template.animations.length && <p className="vk-muted">Belum ada clip animasi. Buat gerakan lalu simpan template.</p>}
            <ol className={styles.animationList}>
              {template.animations.map((animation) => (
                <li key={animation.id} className={styles.animationItem}>
                  <div className={styles.animationHeader}>
                    <strong>{animation.name}</strong>
                    <span className="vk-muted">{animation.durationSec.toFixed(2)} dtk · {isRigAnimation(animation)
                      ? `${animation.rigTracks.length} node track`
                      : `${animation.keyframes.length} keyframe · clip lama`}{animation.loop ? ' · loop' : ' · satu kali'}</span>
                    <div className={styles.row}>
                      <button className="vk-btn vk-btn-ghost" aria-pressed={previewAnimationId === animation.id}
                        onClick={() => togglePreview(animation)}>
                        {previewAnimationId === animation.id ? '■ Hentikan' : '▶ Pratinjau'}
                      </button>
                      <button className="vk-btn vk-btn-ghost" disabled={saving} onClick={() => removeAnimation(animation.id)}>Hapus gerakan</button>
                    </div>
                  </div>
                  <details className={styles.clipEditor}>
                    <summary>Edit gerakan &amp; keyframe</summary>
                    <div className={styles.form}>
                      <label>Nama gerakan
                        <input value={animation.name} maxLength={40}
                          onChange={(e) => updateAnimation(animation.id, { name: e.target.value })} />
                      </label>
                      <label>Durasi (detik)
                        <input type="number" min={0.1} max={OBJECT_ANIMATION_MAX_DURATION_SEC} step={0.05} value={animation.durationSec}
                          onChange={(e) => updateAnimationDuration(animation, e.currentTarget.valueAsNumber)} />
                      </label>
                      <label className={styles.loopLabel}>
                        <input type="checkbox" checked={animation.loop}
                          onChange={(e) => setAnimationLoop(animation, e.target.checked)} />
                        Ulangi gerakan (loop)
                      </label>
                    </div>
                    {isRigAnimation(animation) ? (
                      <>
                        <p className="vk-muted">Transform keyframe bersifat lokal terhadap parent node. Translation dalam meter; rotasi dalam derajat; skala adalah pengali.</p>
                        <div className={styles.row}>
                          <label className={styles.savedSelect}>Tambah track node
                            <select value={rigTrackToAdd} onChange={(e) => setRigTrackToAdd(e.target.value)}>
                              <option value="">Pilih node…</option>
                              {rigNodes.filter((node) => !animation.rigTracks.some((track) => track.nodeId === node.id))
                                .map((node) => <option key={node.id} value={node.id}>{node.name} · {node.id}</option>)}
                            </select>
                          </label>
                          <button className="vk-btn vk-btn-ghost" disabled={!rigTrackToAdd || animation.rigTracks.length >= OBJECT_RIG_MAX_NODES}
                            onClick={() => addRigTrack(animation, rigTrackToAdd)}>Tambah track</button>
                        </div>
                        {animation.rigTracks.map((track, trackIndex) => (
                          <details key={`${animation.id}-${track.nodeId}`} className={styles.keyframe}>
                            <summary>{rigNodes.find((node) => node.id === track.nodeId)?.name ?? track.nodeId} · {track.keyframes.length} keyframe</summary>
                            <button className="vk-btn vk-btn-ghost" disabled={animation.rigTracks.length <= 1}
                              onClick={() => removeRigTrack(animation, trackIndex)}>Hapus track</button>
                            <div className={styles.keyframes}>
                              {track.keyframes.map((keyframe, frameIndex) => (
                                <details key={`${track.nodeId}-${frameIndex}`} className={styles.keyframe}>
                                  <summary>Keyframe {frameIndex + 1} · {keyframe.at.toFixed(2)} dtk</summary>
                                  <label className={styles.keyframeTime}>Waktu (detik)
                                    <input type="number" min={0} max={OBJECT_ANIMATION_MAX_DURATION_SEC} step={0.05} value={keyframe.at}
                                      disabled={frameIndex === 0 || frameIndex === track.keyframes.length - 1}
                                      onChange={(e) => updateRigTrackTime(animation, trackIndex, frameIndex, e.currentTarget.valueAsNumber)} />
                                  </label>
                                  {(['translation', 'rotationDeg', 'scale'] as const).map((key) => (
                                    <fieldset key={key} className={styles.vector}>
                                      <legend>{key === 'translation' ? 'Geser (meter)' : key === 'rotationDeg' ? 'Rotasi (derajat)' : 'Skala pengali'}</legend>
                                      {AXES.map((axis, axisIndex) => (
                                        <label key={axis}>{axis}
                                          <input type="number"
                                            min={key === 'rotationDeg' ? -180 : key === 'scale' ? 0.1 : -2}
                                            max={key === 'rotationDeg' ? 180 : key === 'scale' ? 3 : 2}
                                            step={key === 'rotationDeg' ? 1 : 0.05}
                                            value={keyframe.transform[key][axisIndex]}
                                            onChange={(e) => updateRigTrackTransform(animation, trackIndex, frameIndex, key, axisIndex, e.currentTarget.valueAsNumber)} />
                                        </label>
                                      ))}
                                    </fieldset>
                                  ))}
                                  <button className="vk-btn vk-btn-ghost" disabled={track.keyframes.length <= 2 || frameIndex === 0 || frameIndex === track.keyframes.length - 1}
                                    onClick={() => removeRigKeyframe(animation, trackIndex, frameIndex)}>Hapus keyframe</button>
                                </details>
                              ))}
                            </div>
                          </details>
                        ))}
                        <button className="vk-btn vk-btn-ghost" disabled={animation.rigTracks.some((track) => track.keyframes.length >= 32)
                          || animation.durationSec >= OBJECT_ANIMATION_MAX_DURATION_SEC}
                        onClick={() => addRigKeyframe(animation)}>+ Tambah keyframe untuk semua track</button>
                      </>
                    ) : (
                      <>
                        <p className="vk-muted">Clip lama memakai channel tetap. Buat clip baru untuk memakai rig node hierarkis.</p>
                        <div className={styles.keyframes}>
                          {animation.keyframes.map((keyframe, frameIndex) => (
                            <details key={`${animation.id}-${frameIndex}`} className={styles.keyframe}>
                              <summary>Keyframe {frameIndex + 1} · {keyframe.at.toFixed(2)} dtk</summary>
                              <label className={styles.keyframeTime}>Waktu keyframe (detik)
                                <input type="number" min={0} max={OBJECT_ANIMATION_MAX_DURATION_SEC} step={0.05} value={keyframe.at}
                                  disabled={frameIndex === 0 || frameIndex === animation.keyframes.length - 1}
                                  onChange={(e) => updateKeyframeTime(animation, frameIndex, e.currentTarget.valueAsNumber)} />
                              </label>
                              <fieldset className={styles.vector}>
                                <legend>Tinggi badan (meter)</legend>
                                <label>Naik / turun
                                  <input type="number" min={-0.5} max={2} step={0.05} value={keyframe.pose.bodyLift}
                                    onChange={(e) => updateKeyframeLift(animation, frameIndex, e.currentTarget.valueAsNumber)} />
                                </label>
                              </fieldset>
                              {Object.entries(keyframe.pose.rotations).map(([channel, rotation]) => (
                                <fieldset key={channel} className={styles.vector}>
                                  <legend>Rotasi · {channel}</legend>
                                  {AXES.map((axis, axisIndex) => (
                                    <label key={axis}>{axis}°
                                      <input type="number" min={-180} max={180} step={1} value={rotation[axisIndex]}
                                        onChange={(e) => updateKeyframeRotation(animation, frameIndex, channel as keyof typeof keyframe.pose.rotations, axisIndex, e.currentTarget.valueAsNumber)} />
                                    </label>
                                  ))}
                                </fieldset>
                              ))}
                              <button className="vk-btn vk-btn-ghost" disabled={animation.keyframes.length <= 2 || frameIndex === 0}
                                onClick={() => removeKeyframe(animation, frameIndex)}>Hapus keyframe</button>
                            </details>
                          ))}
                        </div>
                        <button className="vk-btn vk-btn-ghost" disabled={animation.keyframes.length >= 32 || animation.durationSec >= OBJECT_ANIMATION_MAX_DURATION_SEC}
                          onClick={() => addKeyframe(animation)}>+ Tambah keyframe</button>
                      </>
                    )}
                  </details>
                </li>
              ))}
            </ol>
          </section>
          <div className={styles.partsHeader}>
            <h3>Bagian ({template.parts.length}/50)</h3>
            <button className="vk-btn vk-btn-ghost" disabled={template.parts.length >= 50} onClick={addPart}>Tambah bagian</button>
          </div>
          <ul className={styles.parts}>
            {template.parts.map((part) => (
              <li key={part.id}>
                <button className={selectedPartId === part.id ? styles.selectedPart : ''} onClick={() => setSelectedPartId(part.id)}>
                  {part.name} <span className="vk-muted">· {part.shape}</span>
                </button>
              </li>
            ))}
          </ul>
          {selectedPart && (
            <div className={styles.form}>
              <label>Nama bagian
                <input value={selectedPart.name} maxLength={40} onChange={(e) => updatePart(selectedPart.id, { name: e.target.value })} />
              </label>
              <label>Bentuk
                <select value={selectedPart.shape} onChange={(e) => updatePart(selectedPart.id, { shape: e.target.value as ObjectPartShape })}>
                  {OBJECT_PART_SHAPES.map((shape) => <option key={shape} value={shape}>{shape}</option>)}
                </select>
              </label>
              <label>Role preset lama
                <select value={selectedPart.role ?? objectPartRole(selectedPart) ?? 'none'} onChange={(e) => updatePart(selectedPart.id, { role: e.target.value as ObjectPartRole })}>
                  {OBJECT_PART_ROLES.map((role) => <option key={role} value={role}>{role === 'none' ? 'Tidak dianimasikan' : role}</option>)}
                </select>
              </label>
              <label>Warna <input type="color" value={selectedPart.color} onChange={(e) => updatePart(selectedPart.id, { color: e.target.value })} /></label>
              {([
                { key: 'position', title: 'Posisi (meter)', min: -2.5, max: 2.5, step: 0.05 },
                { key: 'rotationDeg', title: 'Rotasi (derajat)', min: -180, max: 180, step: 1 },
                { key: 'scale', title: 'Skala bagian', min: 0.05, max: 3, step: 0.05 },
              ] as const).map(({ key, title, min, max, step }) => (
                <fieldset key={key} className={styles.vector}>
                  <legend>{title}</legend>
                  {AXES.map((axis, index) => (
                    <label key={axis}>{axis}
                      <input type="number" min={min} max={max} step={step} value={selectedPart[key][index]}
                        onChange={(e) => updateVector(selectedPart.id, key, index, e.currentTarget.valueAsNumber)} />
                    </label>
                  ))}
                </fieldset>
              ))}
              <button className="vk-btn vk-btn-ghost" disabled={template.parts.length <= 1} onClick={() => removePart(selectedPart.id)}>Hapus bagian terpilih</button>
            </div>
          )}
          <details>
            <summary>JSON template</summary>
            <pre className={styles.code}>{JSON.stringify(template, null, 2)}</pre>
          </details>
        </section>
      </div>
    </div>
  );
}
