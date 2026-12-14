import * as THREE from "three";

/** The part of a track point this layer needs. Kept local so the renderer can
 *  import this file without a circular type dependency. */
export interface RacingEnvironmentPoint {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  width: number;
  bank?: number;
}

const TREE_TEXTURE = "assets/metabots/tree.png";
const ROCK_TEXTURE = "assets/metabots/rocks.png";

/**
 * A small Three.js layer for the parts of the circuit that are easier to load
 * as art than to build from boxes: roadside trees and rocks. It shares the
 * custom renderer's WebGL2 context and depth buffer, draws before the cars, and
 * then the existing renderer paints the current car meshes on top unchanged.
 */
export class RacingThreeEnvironment {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(63, 1, 0.5, 600);
  private readonly group = new THREE.Group();
  private readonly lowQuality: boolean;
  private treeTexture: THREE.Texture | null = null;
  private rockTexture: THREE.Texture | null = null;
  private pendingTextures = 0;
  private points: readonly RacingEnvironmentPoint[] = [];
  private theme = "default";
  private built = false;
  private disposed = false;
  private bufferWidth = 0;
  private bufferHeight = 0;

  constructor(
    canvas: HTMLCanvasElement,
    context: WebGL2RenderingContext,
    lowQuality: boolean,
    theme: string,
    points: readonly RacingEnvironmentPoint[],
  ) {
    this.lowQuality = lowQuality;
    this.theme = theme;
    this.points = points;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      context,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    // The custom renderer supplies the exact view and projection matrices each
    // frame, so Three must not rebuild the camera from position/rotation.
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
    this.scene.add(this.group);
    this.loadTextures();
  }

  /** Rebuild the roadside dressing when the circuit changes. */
  setTheme(theme: string, points: readonly RacingEnvironmentPoint[]): void {
    this.theme = theme;
    this.points = points;
    this.rebuild();
  }

  /**
   * Draw the environment with the custom renderer's current camera. The custom
   * renderer must restore its own GL state afterwards (see restoreAfterThree).
   */
  render(projection: Float32Array, view: Float32Array): void {
    if (this.disposed || !this.built) return;
    const canvas = this.renderer.domElement;
    const width = canvas.width;
    const height = canvas.height;
    if (width !== this.bufferWidth || height !== this.bufferHeight) {
      this.bufferWidth = width;
      this.bufferHeight = height;
      this.renderer.setSize(width, height, false);
    }

    this.camera.projectionMatrix.fromArray(projection);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.camera.matrixWorldInverse.fromArray(view);
    this.camera.matrixWorld.copy(this.camera.matrixWorldInverse).invert();
    this.camera.matrixWorldNeedsUpdate = false;

    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearGroup();
    this.treeTexture?.dispose();
    this.rockTexture?.dispose();
    this.treeTexture = null;
    this.rockTexture = null;
    this.renderer.dispose();
  }

  private loadTextures(): void {
    const loader = new THREE.TextureLoader();
    this.pendingTextures = 2;
    loader.load(
      TREE_TEXTURE,
      texture => {
        this.treeTexture = this.prepareTexture(texture);
        this.textureReady();
      },
      undefined,
      () => this.textureReady(),
    );
    loader.load(
      ROCK_TEXTURE,
      texture => {
        this.rockTexture = this.prepareRockTexture(texture);
        this.textureReady();
      },
      undefined,
      () => this.textureReady(),
    );
  }

  private textureReady(): void {
    this.pendingTextures--;
    if (this.pendingTextures <= 0) this.rebuild();
  }

  private prepareTexture(texture: THREE.Texture): THREE.Texture {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
  }

  /** The rock sheet is a row of 32x32 sprites; take the first one so the
   *  roadside rocks read as single boulders, not a strip of them. */
  private prepareRockTexture(source: THREE.Texture): THREE.Texture {
    const image = source.image as HTMLImageElement | undefined;
    if (!image) return this.prepareTexture(source);
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) return this.prepareTexture(source);
    context.drawImage(image, 0, 0, 32, 32, 0, 0, 32, 32);
    const texture = new THREE.CanvasTexture(canvas);
    return this.prepareTexture(texture);
  }

  private rebuild(): void {
    this.clearGroup();
    this.built = false;
    if (this.disposed || this.points.length === 0) return;

    // A tunnel full of floating trees would look wrong; the underwater circuit
    // keeps its own bioluminescent scenery. Scorched and icy circuits get rocks.
    if (this.theme === "underwater") return;
    const useRocks = this.theme === "desert"
      || this.theme === "antarctica"
      || this.theme === "volcano"
      || this.theme === "neon"
      || this.theme === "golden"
      || this.theme === "city";
    const texture = useRocks ? this.rockTexture : this.treeTexture;
    if (!texture) return;

    const step = this.lowQuality ? 18 : 8;
    const limit = this.lowQuality ? 12 : 30;
    const materials = this.makeMaterials(texture, useRocks);
    let placed = 0;
    for (let index = 0; index < this.points.length && placed < limit; index += step) {
      const point = this.points[index];
      for (const side of [-1, 1]) {
        const offset = point.width / 2 + (useRocks ? 8 : 15) + (index % 3) * 4;
        const x = point.x - point.dirZ * offset * side;
        const z = point.z + point.dirX * offset * side;
        const y = point.y + (point.bank ?? 0) * offset * side;
        const height = useRocks ? 2.4 : 7.5;
        const sprite = new THREE.Sprite(materials[placed % materials.length]);
        sprite.scale.set(useRocks ? 3.2 : 6.2, height, 1);
        sprite.position.set(x, y + height / 2 - (useRocks ? 0.15 : 0.4), z);
        this.group.add(sprite);
        placed++;
        if (placed >= limit) break;
      }
    }
    this.built = placed > 0;
  }

  private makeMaterials(texture: THREE.Texture, rocks: boolean): THREE.SpriteMaterial[] {
    const colours = rocks
      ? [0xffffff, 0xd8d2c4, 0xb9b4aa]
      : [0xffffff, 0xdce8cf, 0xc7dbb8];
    return colours.map(colour => new THREE.SpriteMaterial({
      map: texture,
      color: colour,
      transparent: true,
      alphaTest: rocks ? 0.2 : 0.35,
      depthWrite: false,
      depthTest: true,
      fog: false,
    }));
  }

  private clearGroup(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (child instanceof THREE.Sprite) child.material.dispose();
    }
    this.built = false;
  }
}
