import { describe, expect, it } from 'vitest';
import {
  createDefaultObjectRig, findDisconnectedObjectParts, isObjectTemplate, neutralObjectAnimationPose, OBJECT_ACTIONS,
  OBJECT_TEMPLATE_EXAMPLES, validateObjectTemplate,
} from '../object-template';
import { ObjectTemplateRig } from '../object-template-rig';
import { createStyle } from '../style';

describe('object templates', () => {
  it('validates built-in animal compositions', () => {
    expect(validateObjectTemplate(OBJECT_TEMPLATE_EXAMPLES.kucing).ok).toBe(true);
    expect(validateObjectTemplate(OBJECT_TEMPLATE_EXAMPLES.anjing).ok).toBe(true);
    expect(findDisconnectedObjectParts(OBJECT_TEMPLATE_EXAMPLES.kucing)).toEqual([]);
    expect(findDisconnectedObjectParts(OBJECT_TEMPLATE_EXAMPLES.anjing)).toEqual([]);
  });

  it('defaults legacy templates to all action presets and rejects duplicate selections', () => {
    const legacy = Object.fromEntries(Object.entries(OBJECT_TEMPLATE_EXAMPLES.kucing).filter(([key]) => key !== 'availableActions'));
    const parsed = validateObjectTemplate(legacy);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.availableActions).toEqual(OBJECT_ACTIONS);
      expect(parsed.value.animations).toEqual([]);
    }

    const duplicated = structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing);
    duplicated.availableActions[1] = duplicated.availableActions[0]!;
    expect(validateObjectTemplate(duplicated)).toMatchObject({ ok: false, issues: [{ path: 'availableActions.1' }] });
  });

  it('detects parts that do not physically connect to the body', () => {
    const detached = structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing);
    detached.parts.find((part) => part.id === 'head')!.position[1] = 1.4;
    expect(findDisconnectedObjectParts(detached)).toContain('head');
  });

  it('rejects duplicate part ids and invalid scales', () => {
    const duplicate = structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing);
    duplicate.parts[1]!.id = duplicate.parts[0]!.id;
    expect(validateObjectTemplate(duplicate)).toMatchObject({ ok: false, issues: [{ path: 'parts.1.id' }] });

    const badScale = structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing);
    badScale.parts[0]!.scale[0] = 0;
    expect(validateObjectTemplate(badScale)).toMatchObject({ ok: false, issues: [{ path: 'parts.0.scale.0' }] });
  });

  it('identifies only the separate object-template document kind', () => {
    expect(isObjectTemplate(OBJECT_TEMPLATE_EXAMPLES.kucing)).toBe(true);
    expect(isObjectTemplate({ id: 'human', body: {} })).toBe(false);
  });

  it('builds semantic pivots and applies deterministic action poses', () => {
    const style = createStyle('flat');
    const rig = new ObjectTemplateRig(OBJECT_TEMPLATE_EXAMPLES.kucing, style);
    const leg = rig.root.getObjectByName('leg_front_left-pivot');
    expect(rig.root.getObjectByName('object-head-pivot')).toBeDefined();
    expect(leg).toBeDefined();
    expect(rig.applyAction('jump', 0.45, 0)).toBeCloseTo(0.24);
    expect(rig.applyAction('jump', 0.9, 0)).toBeCloseTo(0);
    rig.applyAction('walk', 0.25, 0);
    const forward = leg!.rotation.x;
    rig.applyAction('walk', 0.75, 0);
    expect(leg!.rotation.x).not.toBeCloseTo(forward);
    rig.dispose();
    style.dispose();
  });

  it('interpolates saved animation keyframes on rig channels', () => {
    const startPose = neutralObjectAnimationPose();
    const endPose = neutralObjectAnimationPose();
    endPose.rotations.leg_front_left = [40, 0, 0];
    endPose.bodyLift = 0.2;
    const template = {
      ...structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing),
      animations: [{
        id: 'langkah',
        name: 'Langkah',
        durationSec: 1,
        loop: false,
        keyframes: [{ at: 0, pose: startPose }, { at: 1, pose: endPose }],
      }],
    };
    const style = createStyle('flat');
    const rig = new ObjectTemplateRig(template, style);
    const leg = rig.root.getObjectByName('leg_front_left-pivot')!;
    const body = rig.root.getObjectByName('object-body-pivot')!;

    rig.applyAnimation('langkah', 0.5, 0);
    expect(leg.rotation.x).toBeCloseTo((20 * Math.PI) / 180);
    expect(body.position.y).toBeCloseTo(0.57 + 0.1);
    rig.applyAnimation('langkah', 2, 0);
    expect(leg.rotation.x).toBeCloseTo((40 * Math.PI) / 180);
    rig.dispose();
    style.dispose();
  });

  it('builds a default hierarchy and interpolates arbitrary node tracks', () => {
    const template = structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing);
    template.rig = createDefaultObjectRig(template);
    const legNode = template.rig.nodes.find((node) => node.partIds.includes('leg_front_left'))!;
    const bodyNode = template.rig.nodes.find((node) => node.partIds.includes('body'))!;
    expect(legNode.parentId).toBe(bodyNode.id);
    template.animations = [{
      id: 'langkah_node',
      name: 'Langkah node',
      durationSec: 1,
      loop: false,
      format: 'rig',
      rigTracks: [{
        nodeId: legNode.id,
        keyframes: [
          { at: 0, transform: { translation: [0, 0, 0], rotationDeg: [0, 0, 0], scale: [1, 1, 1] } },
          { at: 1, transform: { translation: [0.1, 0, 0], rotationDeg: [0, 0, 90], scale: [1, 1, 1] } },
        ],
      }],
    }];
    expect(validateObjectTemplate(template).ok).toBe(true);

    const style = createStyle('flat');
    const rig = new ObjectTemplateRig(template, style);
    const leg = rig.root.getObjectByName('leg_front_left-pivot')!;
    expect(leg.parent?.name).toBe('object-body-pivot');
    rig.applyAnimation('langkah_node', 0.5, 0);
    expect(leg.rotation.z).toBeCloseTo((45 * Math.PI) / 180);
    expect(leg.position.x).toBeCloseTo(0.05 + (template.rig.nodes.find((node) => node.id === legNode.id)!.pivot[0] - bodyNode.pivot[0]));
    rig.dispose();
    style.dispose();
  });

  it('rejects cyclic rig parent relationships', () => {
    const template = structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing);
    template.rig = createDefaultObjectRig(template);
    const bodyNode = template.rig.nodes.find((node) => node.partIds.includes('body'))!;
    bodyNode.parentId = template.rig.nodes.find((node) => node.id === 'root')!.id;
    template.rig.nodes.find((node) => node.id === 'root')!.parentId = bodyNode.id;
    expect(validateObjectTemplate(template)).toMatchObject({
      ok: false,
      issues: expect.arrayContaining([expect.objectContaining({ message: 'hierarki rig tidak boleh membentuk siklus' })]),
    });
  });

  it('infers a useful default hierarchy from segmented limb and tail part ids', () => {
    const template = structuredClone(OBJECT_TEMPLATE_EXAMPLES.kucing);
    const makePart = (id: string, name: string, position: [number, number, number]) => ({
      id, name, role: 'none' as const, shape: 'capsule' as const, position,
      rotationDeg: [0, 0, 0] as [number, number, number],
      scale: [0.1, 0.2, 0.1] as [number, number, number], color: '#d5a362',
    });
    template.parts.push(
      makePart('leg_fl_upper', 'Kaki depan kiri atas', [-0.1, 0.4, 0.3]),
      makePart('leg_fl_lower', 'Kaki depan kiri bawah', [-0.1, 0.2, 0.3]),
      makePart('paw_fl', 'Telapak depan kiri', [-0.1, 0.05, 0.3]),
      makePart('tail_base', 'Pangkal ekor', [0, 0.6, -0.4]),
      makePart('tail_tip', 'Ujung ekor', [0, 0.7, -0.7]),
    );
    const rig = createDefaultObjectRig(template);
    const nodeFor = (partId: string) => rig.nodes.find((node) => node.partIds.includes(partId))!;
    expect(nodeFor('leg_fl_lower').parentId).toBe(nodeFor('leg_fl_upper').id);
    expect(nodeFor('paw_fl').parentId).toBe(nodeFor('leg_fl_lower').id);
    expect(nodeFor('tail_tip').parentId).toBe(nodeFor('tail_base').id);
  });
});
