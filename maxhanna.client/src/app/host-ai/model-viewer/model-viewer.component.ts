import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  ViewChild,
} from "@angular/core";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Shows one generated 3D file on a small canvas. Drag with a mouse or one
 * finger to rotate the model; scroll or pinch to zoom.
 */
@Component({
  selector: "app-model-viewer",
  standalone: false,
  template: `
    <div class="model-viewer">
      <canvas #canvas class="model-canvas"></canvas>
      <div class="model-status" *ngIf="loading">Loading 3D model…</div>
      <div class="model-status model-status--error" *ngIf="error">
        {{ error }}
      </div>
      <div class="model-hint" *ngIf="!loading && !error">
        Drag to rotate · scroll or pinch to zoom
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        margin-top: 8px;
        max-width: 460px;
      }
      .model-viewer {
        position: relative;
        width: 100%;
        height: 320px;
        overflow: hidden;
        border: 1px solid var(--third-font-color, #555);
        border-radius: 8px;
        background: radial-gradient(circle at 50% 35%, #3a3f4a 0%, #1b1d22 72%);
      }
      .model-canvas {
        display: block;
        width: 100%;
        height: 100%;
        touch-action: none;
        cursor: grab;
        outline: none;
      }
      .model-canvas:active {
        cursor: grabbing;
      }
      .model-status {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 12px;
        color: #ddd;
        font-size: 0.9em;
        text-align: center;
        pointer-events: none;
      }
      .model-status--error {
        color: #ffb4b4;
      }
      .model-hint {
        position: absolute;
        left: 8px;
        right: 8px;
        bottom: 6px;
        color: rgba(255, 255, 255, 0.65);
        font-size: 0.75em;
        text-align: center;
        pointer-events: none;
      }
    `,
  ],
})
export class ModelViewerComponent
  implements AfterViewInit, OnChanges, OnDestroy
{
  @Input() src = "";
  @ViewChild("canvas") canvasRef!: ElementRef<HTMLCanvasElement>;

  loading = false;
  error = "";

  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.PerspectiveCamera;
  private controls?: OrbitControls;
  private modelRoot?: THREE.Object3D;
  private environment?: THREE.Texture;
  private resizeObserver?: ResizeObserver;
  private loadedSrc = "";
  private loadToken = 0;
  private destroyed = false;

  constructor(private cdr: ChangeDetectorRef, private ngZone: NgZone) {}

  ngAfterViewInit(): void {
    this.initScene();
    this.loadCurrent();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["src"] && this.renderer) {
      this.loadedSrc = "";
      this.loadCurrent();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.teardown();
  }

  private initScene(): void {
    try {
      const canvas = this.canvasRef.nativeElement;
      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1;

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = this.environment;
      pmrem.dispose();

      const hemi = new THREE.HemisphereLight(0xffffff, 0x444455, 1.1);
      scene.add(hemi);
      const key = new THREE.DirectionalLight(0xffffff, 2.0);
      key.position.set(3, 5, 4);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xffffff, 1.0);
      fill.position.set(-4, 2, -3);
      scene.add(fill);

      const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
      camera.position.set(2.4, 1.7, 3.0);

      const controls = new OrbitControls(camera, canvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = false;
      controls.minDistance = 0.5;
      controls.maxDistance = 12;
      controls.target.set(0, 0, 0);
      controls.update();

      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.controls = controls;
      this.resize();

      if (typeof ResizeObserver !== "undefined") {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(canvas.parentElement ?? canvas);
      } else {
        window.addEventListener("resize", this.onWindowResize);
      }

      // Draw frames outside Angular so the viewer's loop does not re-render the
      // chat and the reference galleries on every frame.
      this.ngZone.runOutsideAngular(() => {
        renderer.setAnimationLoop(() => {
          controls.update();
          renderer.render(scene, camera);
        });
      });
    } catch (error) {
      console.error("Could not start the 3D viewer:", error);
      this.error = "This browser cannot show 3D models.";
      this.renderer = undefined;
    }
  }

  private loadCurrent(): void {
    const url = (this.src || "").trim();
    if (!url || !this.renderer || !this.scene) return;
    if (url === this.loadedSrc) return;
    this.loadedSrc = url;
    this.clearModel();
    this.loading = true;
    this.error = "";
    const token = ++this.loadToken;
    this.cdr.detectChanges();

    new GLTFLoader().load(
      url,
      (gltf) => {
        if (this.destroyed || token !== this.loadToken || !this.scene) return;
        const root = gltf.scene || gltf.scenes?.[0];
        if (!root) {
          this.failLoad("This 3D file has no visible model.");
          return;
        }
        const box = new THREE.Box3().setFromObject(root);
        if (box.isEmpty()) {
          this.failLoad("This 3D file has no visible model.");
          return;
        }
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxDimension = Math.max(size.x, size.y, size.z) || 1;

        // Wrap the model in a pivot: center it, then scale it to fill the view.
        const pivot = new THREE.Group();
        root.position.sub(center);
        pivot.add(root);
        pivot.scale.setScalar(2.2 / maxDimension);
        this.modelRoot = pivot;
        this.scene.add(pivot);

        if (this.camera && this.controls) {
          this.camera.position.set(2.4, 1.7, 3.0);
          this.controls.target.set(0, 0, 0);
          this.controls.update();
        }
        this.loading = false;
        this.cdr.detectChanges();
      },
      undefined,
      (error) => {
        if (this.destroyed || token !== this.loadToken) return;
        console.error("Could not load the 3D model:", error);
        this.failLoad("Could not load this 3D model.");
      },
    );
  }

  private failLoad(message: string): void {
    this.loading = false;
    this.error = message;
    this.loadedSrc = "";
    this.cdr.detectChanges();
  }

  private resize(): void {
    const canvas = this.canvasRef?.nativeElement;
    const parent = canvas?.parentElement;
    if (!canvas || !parent || !this.renderer || !this.camera) return;
    const width = Math.max(1, Math.floor(parent.clientWidth || 320));
    const height = Math.max(1, Math.floor(parent.clientHeight || 320));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private onWindowResize = () => this.resize();

  private clearModel(): void {
    if (!this.modelRoot) return;
    this.scene?.remove(this.modelRoot);
    this.disposeObject(this.modelRoot);
    this.modelRoot = undefined;
  }

  private disposeObject(object: THREE.Object3D): void {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
          ? [mesh.material]
          : [];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (value && (value as THREE.Texture).isTexture) {
            (value as THREE.Texture).dispose();
          }
        }
        material.dispose?.();
      }
    });
  }

  private teardown(): void {
    this.loadToken += 1;
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = undefined;
    } else {
      window.removeEventListener("resize", this.onWindowResize);
    }
    this.clearModel();
    this.renderer?.setAnimationLoop(null);
    this.controls?.dispose();
    this.controls = undefined;
    if (this.scene) this.scene.environment = null;
    this.environment?.dispose();
    this.environment = undefined;
    this.renderer?.dispose();
    this.renderer = undefined;
    this.scene = undefined;
    this.camera = undefined;
  }
}
