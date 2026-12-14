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
const GIANT_TREE_TEXTURE = "assets/metabots/giantTree.png";
const SHRUB_TEXTURE = "assets/metabots/shrub.png";
const FLOWER_TEXTURE = "assets/metabots/flowerbush.png";

// Green circuits get the softer roadside layers. Rock-only circuits keep their
// boulders alone, and the bridge, tunnel and city circuits keep their own art.
const GIANT_TREE_THEMES = new Set(["default", "mushroom", "hyrule", "rio", "amazon"]);
const SHRUB_THEMES = new Set([
  "default", "miami", "mountain", "alpine", "monaco", "monaco-night", "montreal",
  "italy", "japan", "mushroom", "hyrule", "rio", "amazon", "sonic",
]);
const FLOWER_THEMES = new Set([
  "default", "miami", "monaco", "monaco-night", "montreal", "italy", "japan",
  "mushroom", "hyrule", "rio", "amazon", "sonic",
]);

/**
 * A small Three.js layer for the parts of the circuit that are easier to load
 * as art than to build from boxes: roadside trees, giant trees, rocks, shrubs
 * and flowers. It shares the custom renderer's WebGL2 context and depth buffer,
 * draws before the cars, and then the existing renderer paints the current car
 * meshes on top unchanged.
 */
export class RacingThreeEnvironment {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(63, 1, 0.5, 600);
  private readonly group = new THREE.Group();
  private readonly lowQuality: boolean;
  private treeTexture: THREE.Texture | null = null;
  private rockTexture: THREE.Texture | null = null;
  private giantTreeTexture: THREE.Texture | null = null;
  private shrubTexture: THREE.Texture | null = null;
  private flowerTexture: THREE.Texture | null = null;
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
    this.giantTreeTexture?.dispose();
    this.shrubTexture?.dispose();
    this.flowerTexture?.dispose();
    this.treeTexture = null;
    this.rockTexture = null;
    this.giantTreeTexture = null;
    this.shrubTexture = null;
    this.flowerTexture = null;
    this.renderer.dispose();
  }

  private loadTextures(): void {
    const loader = new THREE.TextureLoader();
    this.pendingTextures = 5;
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
        this.rockTexture = this.prepareFrameTexture(texture, 32, 32);
        this.textureReady();
      },
      undefined,
      () => this.textureReady(),
    );
    loader.load(
      GIANT_TREE_TEXTURE,
      texture => {
        this.giantTreeTexture = this.prepareTexture(texture);
        this.textureReady();
      },
      undefined,
      () => this.textureReady(),
    );
    loader.load(
      SHRUB_TEXTURE,
      texture => {
        this.shrubTexture = this.prepareTexture(texture);
        this.textureReady();
      },
      undefined,
      () => this.textureReady(),
    );
    loader.load(
      FLOWER_TEXTURE,
      texture => {
        // The sheet holds four flower clumps in a row; the first one is enough
        // for a single roadside sprite.
        this.flowerTexture = this.prepareFrameTexture(texture, 18, 16);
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

  /** Take the first cell of a sprite sheet so a roadside sprite shows one
   *  object, not a strip of them. */
  private prepareFrameTexture(source: THREE.Texture, width: number, height: number): THREE.Texture {
    const image = source.image as HTMLImageElement | undefined;
    if (!image) return this.prepareTexture(source);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return this.prepareTexture(source);
    context.drawImage(image, 0, 0, width, height, 0, 0, width, height);
    const texture = new THREE.CanvasTexture(canvas);
    source.dispose();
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
    // The native pipeline leaves every other roadside station to this layer
    // (see the renderer's forest and jungle scenery), so the sprite treeline
    // runs denser than it used to: one quad per tree is the cheapest way to
    // keep the same wall of green.
    const limit = this.lowQuality ? 20 : 48;
    const step = this.lowQuality ? 12 : 5;
    let placed = 0;

    if (texture) {
      const materials = this.makeMaterials(texture, useRocks);
      for (let index = 0; index < this.points.length && placed < limit; index += step) {
        const point = this.points[index];
        for (const side of [-1, 1]) {
          // The sprite trees stand in the band the native treeline uses (22 to
          // 44 units past the road edge), so a station drawn by the mesh ring
          // and the next drawn here read as one treeline.
          const offset = point.width / 2 + (useRocks ? 8 : 20) + (index % 3) * 4;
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
    }

    if (!useRocks && GIANT_TREE_THEMES.has(this.theme)) placed += this.addGiantTrees();
    if (!useRocks && SHRUB_THEMES.has(this.theme)) placed += this.addShrubs();
    if (!useRocks && FLOWER_THEMES.has(this.theme)) placed += this.addFlowers();
    this.built = placed > 0;
  }

  /** A few taller trees sit behind the near treeline, so the forest has depth
   *  without another few hundred native meshes. */
  private addGiantTrees(): number {
    if (!this.giantTreeTexture) return 0;
    const materials = this.makeSpriteMaterials(this.giantTreeTexture, false, [0xffffff, 0xdce8cf]);
    const step = this.lowQuality ? 20 : 9;
    const limit = this.lowQuality ? 6 : 16;
    let placed = 0;
    for (let index = 0; index < this.points.length && placed < limit; index += step) {
      const point = this.points[index];
      for (const side of [-1, 1]) {
        const offset = point.width / 2 + 26 + (index % 3) * 5;
        const x = point.x - point.dirZ * offset * side;
        const z = point.z + point.dirX * offset * side;
        const y = point.y + (point.bank ?? 0) * offset * side;
        const height = this.lowQuality ? 9 : 12;
        const sprite = new THREE.Sprite(materials[placed % materials.length]);
        sprite.scale.set(height * 1.15, height, 1);
        sprite.position.set(x, y + height / 2 - 0.5, z);
        this.group.add(sprite);
        placed++;
        if (placed >= limit) break;
      }
    }
    return placed;
  }

  /** Low shrubs fill the strip between the road and the trees. */
  private addShrubs(): number {
    if (!this.shrubTexture) return 0;
    const materials = this.makeSpriteMaterials(this.shrubTexture, false, [0xffffff, 0xd6e4c4, 0xb9d3a8]);
    const step = this.lowQuality ? 8 : 4;
    const limit = this.lowQuality ? 12 : 36;
    let placed = 0;
    for (let index = 0; index < this.points.length && placed < limit; index += step) {
      const point = this.points[index];
      for (const side of [-1, 1]) {
        const offset = point.width / 2 + 8 + (index % 3) * 1.6;
        const x = point.x - point.dirZ * offset * side;
        const z = point.z + point.dirX * offset * side;
        const y = point.y + (point.bank ?? 0) * offset * side;
        const height = 1.5 + (index % 3) * 0.22;
        const sprite = new THREE.Sprite(materials[placed % materials.length]);
        sprite.scale.set(height * 1.25, height, 1);
        sprite.position.set(x, y + height / 2 - 0.08, z);
        this.group.add(sprite);
        placed++;
        if (placed >= limit) break;
      }
    }
    return placed;
  }

  /** Small flower clumps hug the very edge of the shoulder. */
  private addFlowers(): number {
    if (!this.flowerTexture) return 0;
    const materials = this.makeSpriteMaterials(this.flowerTexture, false, [0xffffff, 0xffe6ef, 0xf2ffd8]);
    const step = this.lowQuality ? 12 : 6;
    const limit = this.lowQuality ? 10 : 30;
    let placed = 0;
    for (let index = 0; index < this.points.length && placed < limit; index += step) {
      const point = this.points[index];
      for (const side of [-1, 1]) {
        const offset = point.width / 2 + 5.2 + (index % 3) * 1.2;
        const x = point.x - point.dirZ * offset * side;
        const z = point.z + point.dirX * offset * side;
        const y = point.y + (point.bank ?? 0) * offset * side;
        const height = 0.85 + (index % 2) * 0.12;
        const sprite = new THREE.Sprite(materials[placed % materials.length]);
        sprite.scale.set(height * 1.15, height, 1);
        sprite.position.set(x, y + height / 2 - 0.03, z);
        this.group.add(sprite);
        placed++;
        if (placed >= limit) break;
      }
    }
    return placed;
  }

  private makeMaterials(texture: THREE.Texture, rocks: boolean): THREE.SpriteMaterial[] {
    return this.makeSpriteMaterials(texture, rocks, rocks
      ? [0xffffff, 0xd8d2c4, 0xb9b4aa]
      : [0xffffff, 0xdce8cf, 0xc7dbb8]);
  }

  private makeSpriteMaterials(texture: THREE.Texture, rocks: boolean, colours: number[]): THREE.SpriteMaterial[] {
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
    // Several sprites share one material; dispose each material once.
    const materials = new Set<THREE.SpriteMaterial>();
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      if (child instanceof THREE.Sprite) materials.add(child.material);
    }
    for (const material of materials) material.dispose();
    this.built = false;
  }
}
