import { Box3, ConeGeometry, Group, Mesh, Vector3, type BufferGeometry } from 'three';
import { box, capsule, cylinder, sphere, torus } from './shapes';
import type { StyleKit } from './style';
import type {
  ObjectAction, ObjectAnimationClip, ObjectPart, ObjectPartRole, ObjectRigNode, ObjectTemplate, Vec3Tuple,
} from './object-template';
import { createDefaultObjectRig, objectPartRole } from './object-template';
const lerpVec3 = (from: readonly number[], to: readonly number[], alpha: number): [number, number, number] => [
  from[0]! + (to[0]! - from[0]!) * alpha,
  from[1]! + (to[1]! - from[1]!) * alpha,
  from[2]! + (to[2]! - from[2]!) * alpha,
];

export class ObjectTemplateRig {
  readonly root = new Group();
  readonly height: number;
  readonly headY: number;
  readonly floorOffset: number;
  private readonly nodeGroups = new Map<string, Group>();
  private readonly nodePivots = new Map<string, Vec3Tuple>();
  private readonly basePositions = new Map<string, Vector3>();
  private readonly baseScales = new Map<string, Vector3>();
  private readonly nodesByRole = new Map<ObjectPartRole, Group[]>();
  private readonly bodyPivot: Group;
  private readonly headPivot: Group | null;
  private readonly legPivots = new Map<ObjectPartRole, Group[]>();
  private readonly tailPivots: Group[] = [];
  private readonly animations: Map<string, ObjectAnimationClip>;

  constructor(template: ObjectTemplate, private readonly style: StyleKit) {
    this.animations = new Map(template.animations.map((animation) => [animation.id, animation]));
    this.root.name = template.species;
    const rig = template.rig ?? createDefaultObjectRig(template);
    for (const node of rig.nodes) {
      const group = new Group();
      group.name = this.groupName(node, template.parts);
      this.nodeGroups.set(node.id, group);
      this.nodePivots.set(node.id, [...node.pivot]);
    }
    for (const node of rig.nodes) {
      const group = this.nodeGroups.get(node.id)!;
      const parent = node.parentId ? this.nodeGroups.get(node.parentId) : this.root;
      const parentPivot: Vec3Tuple = node.parentId ? this.nodePivots.get(node.parentId) ?? [0, 0, 0] : [0, 0, 0];
      group.position.set(
        node.pivot[0] - parentPivot[0],
        node.pivot[1] - parentPivot[1],
        node.pivot[2] - parentPivot[2],
      );
      parent?.add(group);
      this.basePositions.set(node.id, group.position.clone());
      this.baseScales.set(node.id, group.scale.clone());
      for (const partId of node.partIds) {
        const part = template.parts.find((candidate) => candidate.id === partId);
        if (!part) continue;
        const role = objectPartRole(part);
        if (role) this.nodesByRole.set(role, [...(this.nodesByRole.get(role) ?? []), group]);
        this.addPart(group, part, node.pivot);
      }
    }
    for (const part of template.parts) {
      if (rig.nodes.some((node) => node.partIds.includes(part.id))) continue;
      this.addPart(this.root, part, [0, 0, 0]);
    }

    this.bodyPivot = this.nodesByRole.get('body')?.[0] ?? this.nodeGroups.get('root') ?? this.root;
    this.headPivot = this.nodesByRole.get('head')?.[0] ?? null;
    for (const role of ['leg_front_left', 'leg_front_right', 'leg_back_left', 'leg_back_right'] as const) {
      const groups = this.nodesByRole.get(role) ?? [];
      this.legPivots.set(role, groups);
    }
    this.tailPivots.push(...(this.nodesByRole.get('tail') ?? []));
    this.root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(this.root);
    this.height = Math.max(0.1, bounds.max.y - bounds.min.y);
    this.floorOffset = -bounds.min.y;
    const headNode = rig.nodes.find((node) => node.id === this.groupId(this.headPivot));
    this.headY = headNode ? headNode.pivot[1] + this.floorOffset : this.height * 0.75;
  }

  private groupName(node: ObjectRigNode, parts: readonly ObjectPart[]): string {
    const part = node.partIds.map((id) => parts.find((candidate) => candidate.id === id))
      .find((candidate) => candidate && objectPartRole(candidate));
    const partRole = part ? objectPartRole(part) : undefined;
    if (node.id === 'root') return 'object-rig-root';
    if (partRole === 'body') return 'object-body-pivot';
    if (partRole === 'head') return 'object-head-pivot';
    if (part && partRole?.startsWith('leg_')) return `${part.id}-pivot`;
    return part && partRole === 'tail' ? `${part.id}-pivot` : `rig-${node.id}`;
  }

  private groupId(group: Group | null): string | undefined {
    if (!group) return undefined;
    return [...this.nodeGroups.entries()].find(([, candidate]) => candidate === group)?.[0];
  }

  applyAction(action: ObjectAction, tSec: number, actionStart: number): number {
    const localTime = Math.max(0, tSec - actionStart);
    const activeAction = action === 'jump' && localTime >= 0.9 ? 'idle' : action;
    const walking = activeAction === 'walk' || activeAction === 'run';
    const speed = activeAction === 'run' ? 2.8 : 1.7;
    const phase = tSec * Math.PI * speed;
    const swing = walking ? Math.sin(phase) * (activeAction === 'run' ? 0.72 : 0.48) : 0;
    const bob = walking ? Math.abs(Math.cos(phase)) * (activeAction === 'run' ? 0.045 : 0.025) : Math.sin(tSec * Math.PI * 1.2) * 0.012;

    this.resetRigTransforms();
    const bodyBase = this.basePositions.get(this.groupId(this.bodyPivot) ?? '');
    if (bodyBase) this.bodyPivot.position.copy(bodyBase).add(new Vector3(0, bob, 0));
    for (const [role, pivots] of this.legPivots) {
      const sign = role.endsWith('_left') ? 1 : -1;
      const isFront = role.startsWith('leg_front');
      let angle = walking ? swing * sign * (isFront ? 1 : -1) : 0;
      if (activeAction === 'sit') angle = isFront ? -0.75 : 0.55;
      if (activeAction === 'jump') angle = isFront ? -0.9 : 0.8;
      for (const pivot of pivots) pivot.rotation.x = angle;
    }
    for (const pivot of this.tailPivots) {
      pivot.rotation.y = activeAction === 'tail_wag' || walking ? Math.sin(tSec * Math.PI * 5) * 0.55 : 0;
    }

    if (activeAction === 'sit') this.bodyPivot.rotation.x = -0.22;
    if (activeAction === 'look_left') this.headPivot?.rotation.set(0, 0.48, 0);
    if (activeAction === 'look_right') this.headPivot?.rotation.set(0, -0.48, 0);

    if (activeAction === 'jump') {
      return Math.sin((localTime / 0.9) * Math.PI) * 0.24;
    }
    return 0;
  }

  applyAnimation(animationId: string, tSec: number, animationStart: number): void {
    const animation = this.animations.get(animationId);
    if (!animation) throw new Error(`Animasi objek "${animationId}" tidak ditemukan di template "${this.root.name}".`);
    if (animation.format === 'rig') {
      this.applyRigAnimation(animation, tSec, animationStart);
      return;
    }
    this.resetRigTransforms();
    const elapsed = Math.max(0, tSec - animationStart);
    const time = animation.loop ? elapsed % animation.durationSec : Math.min(elapsed, animation.durationSec);
    const frames = animation.keyframes;
    let left = frames[0]!;
    let right = frames.at(-1)!;
    for (let index = 0; index < frames.length - 1; index++) {
      if (time <= frames[index + 1]!.at) {
        left = frames[index]!;
        right = frames[index + 1]!;
        break;
      }
    }
    const linear = right.at === left.at ? 1 : (time - left.at) / (right.at - left.at);
    const alpha = linear * linear * (3 - 2 * linear);
    const channels = ['body', 'head', 'leg_front_left', 'leg_front_right', 'leg_back_left', 'leg_back_right', 'tail'] as const;
    const rotations = Object.fromEntries(channels.map((channel) => [
      channel,
      lerpVec3(left.pose.rotations[channel], right.pose.rotations[channel], alpha),
    ])) as Record<(typeof channels)[number], [number, number, number]>;
    const radians = (rotation: readonly number[]) => rotation.map((deg) => (deg * Math.PI) / 180) as [number, number, number];
    const bodyLift = left.pose.bodyLift + (right.pose.bodyLift - left.pose.bodyLift) * alpha;

    const bodyBase = this.basePositions.get(this.groupId(this.bodyPivot) ?? '');
    if (bodyBase) this.bodyPivot.position.copy(bodyBase).add(new Vector3(0, bodyLift, 0));
    this.bodyPivot.rotation.set(...radians(rotations.body));
    this.headPivot?.rotation.set(...radians(rotations.head));
    for (const channel of ['leg_front_left', 'leg_front_right', 'leg_back_left', 'leg_back_right'] as const) {
      for (const pivot of this.legPivots.get(channel) ?? []) pivot.rotation.set(...radians(rotations[channel]));
    }
    for (const pivot of this.tailPivots) pivot.rotation.set(...radians(rotations.tail));
  }

  private applyRigAnimation(
    animation: Extract<ObjectAnimationClip, { format: 'rig' }>, tSec: number, animationStart: number,
  ): void {
    this.resetRigTransforms();
    const elapsed = Math.max(0, tSec - animationStart);
    const time = animation.loop ? elapsed % animation.durationSec : Math.min(elapsed, animation.durationSec);
    const radians = (rotation: readonly number[]) => rotation.map((deg) => (deg * Math.PI) / 180) as [number, number, number];
    for (const track of animation.rigTracks) {
      const group = this.nodeGroups.get(track.nodeId);
      if (!group) throw new Error(`Node rig "${track.nodeId}" tidak ditemukan pada template "${this.root.name}".`);
      let left = track.keyframes[0]!;
      let right = track.keyframes.at(-1)!;
      for (let index = 0; index < track.keyframes.length - 1; index++) {
        if (time <= track.keyframes[index + 1]!.at) {
          left = track.keyframes[index]!;
          right = track.keyframes[index + 1]!;
          break;
        }
      }
      const linear = right.at === left.at ? 1 : (time - left.at) / (right.at - left.at);
      const alpha = linear * linear * (3 - 2 * linear);
      const translation = lerpVec3(left.transform.translation, right.transform.translation, alpha);
      const rotation = lerpVec3(left.transform.rotationDeg, right.transform.rotationDeg, alpha);
      const scale = lerpVec3(left.transform.scale, right.transform.scale, alpha);
      const base = this.basePositions.get(track.nodeId)!;
      const baseScale = this.baseScales.get(track.nodeId)!;
      group.position.set(base.x + translation[0], base.y + translation[1], base.z + translation[2]);
      group.rotation.set(...radians(rotation));
      group.scale.set(baseScale.x * scale[0], baseScale.y * scale[1], baseScale.z * scale[2]);
    }
  }

  private resetRigTransforms(): void {
    for (const [id, group] of this.nodeGroups) {
      group.position.copy(this.basePositions.get(id)!);
      group.rotation.set(0, 0, 0);
      group.scale.copy(this.baseScales.get(id)!);
    }
  }

  dispose(): void {
    const geometries = new Set<BufferGeometry>();
    this.root.traverse((node) => { if (node instanceof Mesh) geometries.add(node.geometry); });
    geometries.forEach((geometry) => geometry.dispose());
  }

  private addPart(parent: Group, part: ObjectPart, origin: readonly [number, number, number]): void {
    const group = new Group();
    group.name = part.id;
    group.position.set(part.position[0] - origin[0], part.position[1] - origin[1], part.position[2] - origin[2]);
    group.rotation.set(...part.rotationDeg.map((deg) => (deg * Math.PI) / 180) as [number, number, number]);
    group.scale.set(...part.scale);
    this.style.add(group, this.geometry(part), part.color);
    parent.add(group);
  }

  private geometry(part: ObjectPart): BufferGeometry {
    switch (part.shape) {
      case 'sphere': return sphere(this.style, 0.5);
      case 'capsule': return capsule(this.style, 0.25, 0.5);
      case 'box': return box(this.style, 1, 1, 1);
      case 'cylinder': return cylinder(this.style, 0.5, 0.5, 1);
      case 'cone': return new ConeGeometry(0.5, 1, this.style.radial);
      case 'torus': return torus(this.style, 0.35, 0.15);
    }
  }
}
