import { Box3, Euler, Matrix4, Vector3 } from 'three';
import { z } from 'zod';

export const OBJECT_TEMPLATE_KIND = 'object-template';
export const OBJECT_TEMPLATE_VERSION = 1;
export const OBJECT_PART_SHAPES = ['sphere', 'capsule', 'box', 'cylinder', 'cone', 'torus'] as const;
export type ObjectPartShape = (typeof OBJECT_PART_SHAPES)[number];
export const OBJECT_PART_ROLES = [
  'none', 'body', 'head', 'head_detail', 'leg_front_left', 'leg_front_right', 'leg_back_left', 'leg_back_right', 'tail',
] as const;
export type ObjectPartRole = (typeof OBJECT_PART_ROLES)[number];
export type Vec3Tuple = [number, number, number];
export const OBJECT_ACTIONS = ['idle', 'walk', 'run', 'sit', 'jump', 'tail_wag', 'look_left', 'look_right'] as const;
export type ObjectAction = (typeof OBJECT_ACTIONS)[number];
export const OBJECT_ACTION_LABELS: Record<ObjectAction, string> = {
  idle: 'Diam / idle',
  walk: 'Jalan di tempat',
  run: 'Lari di tempat',
  sit: 'Duduk',
  jump: 'Melompat',
  tail_wag: 'Kibas ekor',
  look_left: 'Menoleh kiri',
  look_right: 'Menoleh kanan',
};
export const OBJECT_ANIMATION_CHANNELS = [
  'body', 'head', 'leg_front_left', 'leg_front_right', 'leg_back_left', 'leg_back_right', 'tail',
] as const;
export type ObjectAnimationChannel = (typeof OBJECT_ANIMATION_CHANNELS)[number];

export interface ObjectAnimationPose {
  rotations: Record<ObjectAnimationChannel, Vec3Tuple>;
  bodyLift: number;
}

export interface LegacyObjectAnimationKeyframe {
  at: number;
  pose: ObjectAnimationPose;
}

export interface ObjectRigTransform {
  translation: Vec3Tuple;
  rotationDeg: Vec3Tuple;
  scale: Vec3Tuple;
}

export interface ObjectRigKeyframe {
  at: number;
  transform: ObjectRigTransform;
}

export interface ObjectRigTrack {
  nodeId: string;
  keyframes: ObjectRigKeyframe[];
}

interface ObjectAnimationClipBase {
  id: string;
  name: string;
  durationSec: number;
  loop: boolean;
}

export type ObjectAnimationClip = ObjectAnimationClipBase & (
  | { format?: 'channels'; keyframes: LegacyObjectAnimationKeyframe[]; rigTracks?: never }
  | { format: 'rig'; rigTracks: ObjectRigTrack[]; keyframes?: never }
);

export interface ObjectRigNode {
  id: string;
  name: string;
  parentId: string | null;
  pivot: Vec3Tuple;
  partIds: string[];
}

export interface ObjectRig {
  nodes: ObjectRigNode[];
}

export const OBJECT_ANIMATION_MAX_DURATION_SEC = 15;
export const OBJECT_RIG_MAX_NODES = 64;

export function neutralObjectAnimationPose(): ObjectAnimationPose {
  return {
    rotations: {
      body: [0, 0, 0],
      head: [0, 0, 0],
      leg_front_left: [0, 0, 0],
      leg_front_right: [0, 0, 0],
      leg_back_left: [0, 0, 0],
      leg_back_right: [0, 0, 0],
      tail: [0, 0, 0],
    },
    bodyLift: 0,
  };
}

export interface ObjectPart {
  id: string;
  name: string;
  role?: ObjectPartRole;
  shape: ObjectPartShape;
  position: Vec3Tuple;
  rotationDeg: Vec3Tuple;
  scale: Vec3Tuple;
  color: string;
}

export interface ObjectTemplate {
  kind: typeof OBJECT_TEMPLATE_KIND;
  version: typeof OBJECT_TEMPLATE_VERSION;
  species: string;
  parts: ObjectPart[];
  rig?: ObjectRig;
  availableActions: ObjectAction[];
  animations: ObjectAnimationClip[];
}

export type ObjectMovementOption =
  | { kind: 'animation'; value: string; label: string; animationId: string }
  | { kind: 'legacy'; value: string; label: string; action: ObjectAction };

export function objectTemplateMovementOptions(template: ObjectTemplate): ObjectMovementOption[] {
  if (template.animations.length) {
    return template.animations.map((animation) => ({
      kind: 'animation', value: `animation:${animation.id}`, label: animation.name, animationId: animation.id,
    }));
  }
  return template.availableActions.map((action) => ({
    kind: 'legacy', value: `preset:${action}`, label: OBJECT_ACTION_LABELS[action], action,
  }));
}

const vec3 = (min: number, max: number) => z.tuple([
  z.number().min(min).max(max),
  z.number().min(min).max(max),
  z.number().min(min).max(max),
]);

function sameRigTransform(left: ObjectRigTransform, right: ObjectRigTransform): boolean {
  return (['translation', 'rotationDeg', 'scale'] as const).every((key) =>
    left[key].every((value, axis) => Math.abs(value - right[key][axis]!) <= 0.001));
}

const animationPoseSchema = z.strictObject({
  rotations: z.strictObject({
    body: vec3(-180, 180),
    head: vec3(-180, 180),
    leg_front_left: vec3(-180, 180),
    leg_front_right: vec3(-180, 180),
    leg_back_left: vec3(-180, 180),
    leg_back_right: vec3(-180, 180),
    tail: vec3(-180, 180),
  }),
  bodyLift: z.number().min(-0.5).max(2),
});

const clipBaseSchema = {
  id: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  name: z.string().trim().min(1).max(40),
  durationSec: z.number().min(0.1).max(OBJECT_ANIMATION_MAX_DURATION_SEC),
  loop: z.boolean(),
};

const legacyAnimationSchema = z.strictObject({
  ...clipBaseSchema,
  format: z.literal('channels').optional(),
  keyframes: z.array(z.strictObject({
    at: z.number().min(0).max(OBJECT_ANIMATION_MAX_DURATION_SEC),
    pose: animationPoseSchema,
  })).min(2).max(32),
}).superRefine((animation, ctx) => {
  if (Math.abs(animation.keyframes[0]!.at) > 0.001) {
    ctx.addIssue({ code: 'custom', path: ['keyframes', 0, 'at'], message: 'keyframe pertama harus dimulai pada 0 detik' });
  }
  animation.keyframes.forEach((keyframe, index) => {
    if (index > 0 && keyframe.at <= animation.keyframes[index - 1]!.at) {
      ctx.addIssue({ code: 'custom', path: ['keyframes', index, 'at'], message: 'waktu keyframe harus berurutan dan berbeda' });
    }
  });
  const last = animation.keyframes.at(-1);
  if (last && Math.abs(last.at - animation.durationSec) > 0.001) {
    ctx.addIssue({ code: 'custom', path: ['durationSec'], message: 'durasi animasi harus sama dengan waktu keyframe terakhir' });
  }
});

const rigAnimationSchema = z.strictObject({
  ...clipBaseSchema,
  format: z.literal('rig'),
  rigTracks: z.array(z.strictObject({
    nodeId: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    keyframes: z.array(z.strictObject({
      at: z.number().min(0).max(OBJECT_ANIMATION_MAX_DURATION_SEC),
      transform: z.strictObject({
        translation: vec3(-2, 2),
        rotationDeg: vec3(-180, 180),
        scale: vec3(0.1, 3),
      }),
    })).min(2).max(32),
  })).min(1).max(OBJECT_RIG_MAX_NODES),
}).superRefine((animation, ctx) => {
  const seenTracks = new Set<string>();
  animation.rigTracks.forEach((track, trackIndex) => {
    if (seenTracks.has(track.nodeId)) {
      ctx.addIssue({ code: 'custom', path: ['rigTracks', trackIndex, 'nodeId'], message: 'track rig harus unik per node' });
    }
    seenTracks.add(track.nodeId);
    if (Math.abs(track.keyframes[0]!.at) > 0.001) {
      ctx.addIssue({ code: 'custom', path: ['rigTracks', trackIndex, 'keyframes', 0, 'at'], message: 'keyframe pertama harus dimulai pada 0 detik' });
    }
    track.keyframes.forEach((keyframe, index) => {
      if (index > 0 && keyframe.at <= track.keyframes[index - 1]!.at) {
        ctx.addIssue({ code: 'custom', path: ['rigTracks', trackIndex, 'keyframes', index, 'at'], message: 'waktu keyframe harus berurutan dan berbeda' });
      }
    });
    const last = track.keyframes.at(-1);
    if (last && Math.abs(last.at - animation.durationSec) > 0.001) {
      ctx.addIssue({ code: 'custom', path: ['rigTracks', trackIndex, 'keyframes'], message: 'track rig harus berakhir pada durasi clip' });
    }
    if (animation.loop && last && !sameRigTransform(track.keyframes[0]!.transform, last.transform)) {
      ctx.addIssue({ code: 'custom', path: ['rigTracks', trackIndex, 'keyframes'], message: 'pose awal dan akhir track loop harus sama' });
    }
  });
});

export const objectAnimationSchema = z.union([legacyAnimationSchema, rigAnimationSchema]);

const rigSchema = z.strictObject({
  nodes: z.array(z.strictObject({
    id: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    name: z.string().trim().min(1).max(40),
    parentId: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/).nullable(),
    pivot: vec3(-2.5, 2.5),
    partIds: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)).max(50),
  })).min(1).max(OBJECT_RIG_MAX_NODES),
}).superRefine((rig, ctx) => {
  const nodes = new Map<string, number>();
  rig.nodes.forEach((node, index) => {
    if (nodes.has(node.id)) ctx.addIssue({ code: 'custom', path: ['nodes', index, 'id'], message: 'id node rig harus unik' });
    nodes.set(node.id, index);
  });
  rig.nodes.forEach((node, index) => {
    if (node.parentId && !nodes.has(node.parentId)) {
      ctx.addIssue({ code: 'custom', path: ['nodes', index, 'parentId'], message: `parent "${node.parentId}" tidak ditemukan` });
      return;
    }
    const seen = new Set<string>([node.id]);
    let parentId = node.parentId;
    while (parentId) {
      if (seen.has(parentId)) {
        ctx.addIssue({ code: 'custom', path: ['nodes', index, 'parentId'], message: 'hierarki rig tidak boleh membentuk siklus' });
        break;
      }
      seen.add(parentId);
      const parentIndex = nodes.get(parentId);
      if (parentIndex === undefined) break;
      parentId = rig.nodes[parentIndex]!.parentId;
    }
  });
});

export const objectTemplateSchema = z.strictObject({
  kind: z.literal(OBJECT_TEMPLATE_KIND),
  version: z.literal(OBJECT_TEMPLATE_VERSION),
  species: z.string().trim().min(1).max(40),
  rig: rigSchema.optional(),
  availableActions: z.array(z.enum(OBJECT_ACTIONS)).max(OBJECT_ACTIONS.length).default([...OBJECT_ACTIONS]),
  animations: z.array(objectAnimationSchema).max(20).default([]),
  parts: z.array(z.strictObject({
    id: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    name: z.string().trim().min(1).max(40),
    role: z.enum(OBJECT_PART_ROLES).optional(),
    shape: z.enum(OBJECT_PART_SHAPES),
    position: vec3(-2.5, 2.5),
    rotationDeg: vec3(-180, 180),
    scale: vec3(0.05, 3),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  })).min(1).max(50),
}).superRefine((template, ctx) => {
  const seen = new Set<string>();
  template.parts.forEach((part, index) => {
    if (seen.has(part.id)) ctx.addIssue({ code: 'custom', path: ['parts', index, 'id'], message: 'id bagian harus unik' });
    seen.add(part.id);
  });
  const seenActions = new Set<ObjectAction>();
  template.availableActions.forEach((action, index) => {
    if (seenActions.has(action)) ctx.addIssue({ code: 'custom', path: ['availableActions', index], message: 'gerakan harus unik' });
    seenActions.add(action);
  });
  const seenAnimations = new Set<string>();
  template.animations.forEach((animation, index) => {
    if (seenAnimations.has(animation.id)) {
      ctx.addIssue({ code: 'custom', path: ['animations', index, 'id'], message: 'id animasi harus unik' });
    }
    seenAnimations.add(animation.id);
    if (animation.format === 'rig' && template.rig) {
      const rigNodes = new Set(template.rig.nodes.map((node) => node.id));
      animation.rigTracks.forEach((track, trackIndex) => {
        if (!rigNodes.has(track.nodeId)) {
          ctx.addIssue({ code: 'custom', path: ['animations', index, 'rigTracks', trackIndex, 'nodeId'], message: `node rig "${track.nodeId}" tidak ditemukan` });
        }
      });
    }
  });
  if (template.rig) {
    const partIds = new Set(template.parts.map((part) => part.id));
    const boundParts = new Set<string>();
    template.rig.nodes.forEach((node, nodeIndex) => {
      node.partIds.forEach((partId, partIndex) => {
        if (!partIds.has(partId)) {
          ctx.addIssue({ code: 'custom', path: ['rig', 'nodes', nodeIndex, 'partIds', partIndex], message: `bagian "${partId}" tidak ditemukan` });
        }
        if (boundParts.has(partId)) {
          ctx.addIssue({ code: 'custom', path: ['rig', 'nodes', nodeIndex, 'partIds', partIndex], message: `bagian "${partId}" sudah terikat ke node rig lain` });
        }
        boundParts.add(partId);
      });
    });
  }
});

const ROLE_IDS: Record<string, ObjectPartRole> = {
  body: 'body', badan: 'body',
  head: 'head', kepala: 'head',
  muzzle: 'head_detail', moncong: 'head_detail', nose: 'head_detail', hidung: 'head_detail',
  eye_left: 'head_detail', eye_right: 'head_detail', ear_left: 'head_detail', ear_right: 'head_detail',
  tail: 'tail', ekor: 'tail',
  leg_front_left: 'leg_front_left', kaki_depan_kiri: 'leg_front_left',
  leg_front_right: 'leg_front_right', kaki_depan_kanan: 'leg_front_right',
  leg_back_left: 'leg_back_left', kaki_belakang_kiri: 'leg_back_left',
  leg_back_right: 'leg_back_right', kaki_belakang_kanan: 'leg_back_right',
  leg_fl_upper: 'leg_front_left', leg_fl_lower: 'leg_front_left', paw_fl: 'leg_front_left',
  leg_fr_upper: 'leg_front_right', leg_fr_lower: 'leg_front_right', paw_fr: 'leg_front_right',
  leg_bl_upper: 'leg_back_left', leg_bl_lower: 'leg_back_left', paw_bl: 'leg_back_left',
  leg_br_upper: 'leg_back_right', leg_br_lower: 'leg_back_right', paw_br: 'leg_back_right',
  tail_base: 'tail', tail_tip: 'tail',
};

export function objectPartRole(part: ObjectPart): ObjectPartRole | undefined {
  if (part.role) return part.role === 'none' ? undefined : part.role;
  return ROLE_IDS[part.id.toLowerCase()] ?? ROLE_IDS[part.name.toLowerCase().replaceAll(' ', '_')];
}

function inferredPartRole(part: ObjectPart): ObjectPartRole | undefined {
  return ROLE_IDS[part.id.toLowerCase()] ?? ROLE_IDS[part.name.toLowerCase().replaceAll(' ', '_')];
}

export function createDefaultObjectRig(template: Pick<ObjectTemplate, 'parts'>): ObjectRig {
  const body = template.parts.find((part) => inferredPartRole(part) === 'body');
  const head = template.parts.find((part) => inferredPartRole(part) === 'head');
  const nodes: ObjectRigNode[] = [{ id: 'root', name: 'Root', parentId: null, pivot: [0, 0, 0], partIds: [] }];
  const usedIds = new Set(['root']);
  const nodeByPart = new Map<string, string>();
  for (const part of template.parts) {
    const baseId = `node_${part.id}`.slice(0, 40);
    let id = baseId;
    for (let suffix = 2; usedIds.has(id); suffix++) id = `${baseId.slice(0, 36)}_${suffix}`;
    usedIds.add(id);
    nodeByPart.set(part.id, id);
  }
  const bodyNodeId = body ? nodeByPart.get(body.id)! : 'root';
  const headNodeId = head ? nodeByPart.get(head.id)! : bodyNodeId;

  for (const part of template.parts) {
    const role = inferredPartRole(part);
    const id = nodeByPart.get(part.id)!;
    const parentId = role === 'body' ? 'root'
      : role === 'head' ? bodyNodeId
        : role === 'head_detail' ? headNodeId
        : bodyNodeId;
    let pivot: Vec3Tuple = [...part.position];
    if (role?.startsWith('leg_')) {
      pivot = [part.position[0], part.position[1] + part.scale[1] * 0.45, part.position[2]];
    } else if (role === 'tail') {
      const axis = new Vector3(0, part.scale[1] * 0.5, 0).applyMatrix4(
        new Matrix4().makeRotationFromEuler(new Euler(...part.rotationDeg.map((deg) => (deg * Math.PI) / 180) as Vec3Tuple)),
      );
      pivot = [part.position[0] - axis.x, part.position[1] - axis.y, part.position[2] - axis.z];
    }
    nodes.push({
      id,
      name: part.name,
      parentId: id === 'root' ? null : parentId,
      pivot,
      partIds: [part.id],
    });
  }

  const nodeLookup = new Map(nodes.map((node) => [node.id, node]));
  for (const part of template.parts) {
    const partId = part.id.toLowerCase();
    const node = nodeLookup.get(nodeByPart.get(part.id)!);
    if (!node) continue;
    const segment = partId.match(/^(leg_(?:front|back)_(?:left|right)|leg_(?:fl|fr|bl|br))_(upper|lower)$/);
    const paw = partId.match(/^(?:paw|foot)_(fl|fr|bl|br|front_left|front_right|back_left|back_right)$/);
    const tailTip = partId === 'tail_tip';
    const pawLongSide: Record<string, string> = {
      fl: 'front_left', fr: 'front_right', bl: 'back_left', br: 'back_right',
    };
    const pawSide = paw?.[1];
    const parentPartIds = segment?.[2] === 'lower'
      ? [`${segment[1]}_upper`]
      : pawSide
        ? [`leg_${pawSide}_lower`, `leg_${pawLongSide[pawSide] ?? pawSide}_lower`]
        : tailTip ? ['tail_base'] : [];
    const parentPartId = parentPartIds.find((candidate) => nodeByPart.has(candidate));
    const parentNode = parentPartId ? nodeLookup.get(nodeByPart.get(parentPartId)!) : undefined;
    if (parentNode) node.parentId = parentNode.id;
  }
  return { nodes };
}

export type ObjectTemplateIssue = { path: string; message: string };
export type ObjectTemplateValidation =
  | { ok: true; value: ObjectTemplate }
  | { ok: false; issues: ObjectTemplateIssue[] };

export function isObjectTemplate(value: unknown): value is Record<string, unknown> & { kind: typeof OBJECT_TEMPLATE_KIND } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && (value as { kind?: unknown }).kind === OBJECT_TEMPLATE_KIND;
}

export function validateObjectTemplate(value: unknown): ObjectTemplateValidation {
  const result = objectTemplateSchema.safeParse(value);
  if (result.success) {
    const normalized = { ...result.data, rig: result.data.rig ?? createDefaultObjectRig(result.data) };
    const rigIds = new Set(normalized.rig.nodes.map((node) => node.id));
    const missingTrack = normalized.animations.flatMap((animation, animationIndex) =>
      animation.format === 'rig'
        ? animation.rigTracks.flatMap((track, trackIndex) => rigIds.has(track.nodeId) ? [] : [{
          path: `animations.${animationIndex}.rigTracks.${trackIndex}.nodeId`,
          message: `node rig "${track.nodeId}" tidak ditemukan`,
        }])
        : []);
    if (missingTrack.length) return { ok: false, issues: missingTrack };
    return { ok: true, value: normalized };
  }
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  };
}

const PART_HALF_EXTENTS: Record<ObjectPartShape, Vec3Tuple> = {
  sphere: [0.5, 0.5, 0.5],
  capsule: [0.25, 0.5, 0.25],
  box: [0.5, 0.5, 0.5],
  cylinder: [0.5, 0.5, 0.5],
  cone: [0.5, 0.5, 0.5],
  torus: [0.5, 0.5, 0.5],
};

function partBounds(part: ObjectPart): Box3 {
  const extents = PART_HALF_EXTENTS[part.shape].map((extent, axis) => extent * part.scale[axis]!) as Vec3Tuple;
  const bounds = new Box3(
    new Vector3(-extents[0], -extents[1], -extents[2]),
    new Vector3(extents[0], extents[1], extents[2]),
  );
  const rotation = new Euler(...part.rotationDeg.map((deg) => (deg * Math.PI) / 180) as Vec3Tuple, 'XYZ');
  bounds.applyMatrix4(new Matrix4().makeRotationFromEuler(rotation));
  bounds.translate(new Vector3(...part.position));
  return bounds;
}

export function findDisconnectedObjectParts(template: ObjectTemplate): string[] {
  const parts = template.parts;
  if (parts.length < 2) return [];

  const bounds = parts.map(partBounds);
  const connected = new Set<number>([Math.max(0, parts.findIndex((part) => part.id === 'body'))]);
  const queue = [...connected];
  while (queue.length) {
    const current = queue.shift()!;
    for (let candidate = 0; candidate < parts.length; candidate++) {
      if (connected.has(candidate)) continue;
      if (bounds[current]!.clone().expandByScalar(0.02).intersectsBox(bounds[candidate]!.clone().expandByScalar(0.02))) {
        connected.add(candidate);
        queue.push(candidate);
      }
    }
  }
  return parts.filter((_, index) => !connected.has(index)).map((part) => part.id);
}

const part = (
  id: string, name: string, shape: ObjectPartShape, position: Vec3Tuple, scale: Vec3Tuple, color: string,
  rotationDeg: Vec3Tuple = [0, 0, 0],
  role?: ObjectPartRole,
): ObjectPart => ({ id, name, shape, position, rotationDeg, scale, color, ...(role ? { role } : {}) });

export const OBJECT_TEMPLATE_EXAMPLES: Record<'kucing' | 'anjing', ObjectTemplate> = {
  kucing: {
    kind: OBJECT_TEMPLATE_KIND, version: OBJECT_TEMPLATE_VERSION, species: 'kucing', availableActions: [...OBJECT_ACTIONS], animations: [],
    parts: [
      part('body', 'Badan', 'capsule', [0, 0.57, -0.02], [0.42, 0.72, 0.6], '#d5a362', [90, 0, 0], 'body'),
      part('head', 'Kepala', 'sphere', [0, 0.72, 0.43], [0.34, 0.32, 0.31], '#d5a362', [0, 0, 0], 'head'),
      part('muzzle', 'Moncong', 'sphere', [0, 0.69, 0.59], [0.18, 0.12, 0.15], '#f0d7b2', [0, 0, 0], 'head_detail'),
      part('nose', 'Hidung', 'sphere', [0, 0.69, 0.7], [0.05, 0.05, 0.05], '#e58d9a', [0, 0, 0], 'head_detail'),
      part('ear_left', 'Telinga kiri', 'cone', [-0.22, 0.98, 0.4], [0.12, 0.24, 0.12], '#d5a362', [0, 0, -12], 'head_detail'),
      part('ear_right', 'Telinga kanan', 'cone', [0.22, 0.98, 0.4], [0.12, 0.24, 0.12], '#d5a362', [0, 0, 12], 'head_detail'),
      part('eye_left', 'Mata kiri', 'sphere', [-0.13, 0.77, 0.58], [0.05, 0.055, 0.05], '#29212a', [0, 0, 0], 'head_detail'),
      part('eye_right', 'Mata kanan', 'sphere', [0.13, 0.77, 0.58], [0.05, 0.055, 0.05], '#29212a', [0, 0, 0], 'head_detail'),
      part('leg_front_left', 'Kaki depan kiri', 'capsule', [-0.1, 0.25, 0.3], [0.11, 0.5, 0.11], '#d5a362', [0, 0, 0], 'leg_front_left'),
      part('leg_front_right', 'Kaki depan kanan', 'capsule', [0.1, 0.25, 0.3], [0.11, 0.5, 0.11], '#d5a362', [0, 0, 0], 'leg_front_right'),
      part('leg_back_left', 'Kaki belakang kiri', 'capsule', [-0.1, 0.25, -0.3], [0.12, 0.5, 0.13], '#d5a362', [0, 0, 0], 'leg_back_left'),
      part('leg_back_right', 'Kaki belakang kanan', 'capsule', [0.1, 0.25, -0.3], [0.12, 0.5, 0.13], '#d5a362', [0, 0, 0], 'leg_back_right'),
      part('tail', 'Ekor', 'capsule', [0, 0.68, -0.48], [0.09, 0.35, 0.09], '#d5a362', [-65, 0, 0], 'tail'),
    ],
  },
  anjing: {
    kind: OBJECT_TEMPLATE_KIND, version: OBJECT_TEMPLATE_VERSION, species: 'anjing', availableActions: [...OBJECT_ACTIONS], animations: [],
    parts: [
      part('body', 'Badan', 'capsule', [0, 0.57, -0.02], [0.45, 0.74, 0.62], '#a66b42', [90, 0, 0], 'body'),
      part('head', 'Kepala', 'sphere', [0, 0.74, 0.45], [0.35, 0.34, 0.34], '#a66b42', [0, 0, 0], 'head'),
      part('muzzle', 'Moncong', 'capsule', [0, 0.7, 0.6], [0.15, 0.24, 0.12], '#e9d2b2', [90, 0, 0], 'head_detail'),
      part('nose', 'Hidung', 'sphere', [0, 0.7, 0.72], [0.07, 0.05, 0.05], '#29212a', [0, 0, 0], 'head_detail'),
      part('ear_left', 'Telinga kiri', 'capsule', [-0.16, 0.8, 0.44], [0.1, 0.25, 0.1], '#71432e', [0, 0, -28], 'head_detail'),
      part('ear_right', 'Telinga kanan', 'capsule', [0.16, 0.8, 0.44], [0.1, 0.25, 0.1], '#71432e', [0, 0, 28], 'head_detail'),
      part('eye_left', 'Mata kiri', 'sphere', [-0.13, 0.78, 0.59], [0.05, 0.055, 0.05], '#29212a', [0, 0, 0], 'head_detail'),
      part('eye_right', 'Mata kanan', 'sphere', [0.13, 0.78, 0.59], [0.05, 0.055, 0.05], '#29212a', [0, 0, 0], 'head_detail'),
      part('leg_front_left', 'Kaki depan kiri', 'capsule', [-0.11, 0.25, 0.31], [0.12, 0.5, 0.12], '#a66b42', [0, 0, 0], 'leg_front_left'),
      part('leg_front_right', 'Kaki depan kanan', 'capsule', [0.11, 0.25, 0.31], [0.12, 0.5, 0.12], '#a66b42', [0, 0, 0], 'leg_front_right'),
      part('leg_back_left', 'Kaki belakang kiri', 'capsule', [-0.11, 0.25, -0.3], [0.13, 0.5, 0.14], '#a66b42', [0, 0, 0], 'leg_back_left'),
      part('leg_back_right', 'Kaki belakang kanan', 'capsule', [0.11, 0.25, -0.3], [0.13, 0.5, 0.14], '#a66b42', [0, 0, 0], 'leg_back_right'),
      part('tail', 'Ekor', 'capsule', [0, 0.68, -0.48], [0.08, 0.3, 0.08], '#a66b42', [-50, 0, 0], 'tail'),
    ],
  },
};
