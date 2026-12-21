import {
  AmbientLight, Box3, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { createStyle, type StyleKit } from './style';
import type { ObjectTemplate } from './object-template';
import { ObjectTemplateRig } from './object-template-rig';
import type { StyleId } from './types';

export class ObjectTemplateStage {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(35, 1, 0.1, 30);
  private rig: ObjectTemplateRig | null = null;
  private style: StyleKit | null = null;

  constructor(readonly canvas: HTMLCanvasElement, styleId: StyleId = 'toy') {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(canvas.width, canvas.height, false);
    this.scene.background = new Color('#e8e1d7');
    this.camera.position.set(0, 1.15, 4.2);
    this.camera.lookAt(0, 0.75, 0);

    this.scene.add(new AmbientLight(0xffffff, 1.25), new HemisphereLight(0xffffff, 0x806b57, 1.5));
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(-3, 5, 4);
    this.scene.add(key);
    const floor = new Mesh(new PlaneGeometry(20, 20), new MeshStandardMaterial({ color: '#b8aa96', roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.03;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.styleId = styleId;
  }

  private readonly styleId: StyleId;

  load(template: ObjectTemplate): void {
    this.clearObject();
    const style = createStyle(this.styleId);
    const rig = new ObjectTemplateRig(template, style);
    this.scene.add(rig.root);
    rig.root.position.y = rig.floorOffset;
    this.rig = rig;
    this.style = style;
    rig.root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(rig.root);
    const size = bounds.getSize(new Vector3());
    const center = bounds.getCenter(new Vector3());
    const frameSize = Math.max(size.x, size.y, size.z, 0.5);
    const distance = (frameSize / (2 * Math.tan((this.camera.fov * Math.PI) / 360))) * 1.35;
    this.camera.position.set(center.x, center.y + size.y * 0.08, center.z + distance);
    this.camera.lookAt(center);
  }

  render(angleDeg = 0, animationId?: string, timeSec = 0): void {
    if (this.rig) {
      this.rig.root.rotation.y = (angleDeg * Math.PI) / 180;
      this.rig.root.position.y = this.rig.floorOffset;
      if (animationId) this.rig.applyAnimation(animationId, timeSec, 0);
      else this.rig.applyAction('idle', 0, 0);
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.clearObject();
    this.scene.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        if (object.material instanceof MeshStandardMaterial) object.material.dispose();
      }
    });
    this.renderer.dispose();
  }

  private clearObject(): void {
    if (this.rig) {
      this.scene.remove(this.rig.root);
      this.rig.dispose();
      this.rig = null;
    }
    this.style?.dispose();
    this.style = null;
  }
}
