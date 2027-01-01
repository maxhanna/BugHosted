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

interface RoadPixels {
  size: number;
  data: Uint8Array;
}
export interface RoadTextureSet {
  track?: RoadPixels;
  grass?: RoadPixels;
  deck?: RoadPixels;
  curb?: RoadPixels;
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
  private readonly groundElev: (x: number, z: number) => number;
  private readonly meshMaterials = new Map<string, THREE.Material>();
  private readonly nightStyle: boolean;
  private roadTextures: RoadTextureSet = {};
  private roadMaps: { track?: THREE.Texture; grass?: THREE.Texture; deck?: THREE.Texture; curb?: THREE.Texture } = {};
  private roadMaterials: THREE.Material[] = [];
  private roadBuilt = false;

  constructor(
    canvas: HTMLCanvasElement,
    context: WebGL2RenderingContext,
    lowQuality: boolean,
    theme: string,
    points: readonly RacingEnvironmentPoint[],
    groundElev?: (x: number, z: number) => number,
  ) {
    this.lowQuality = lowQuality;
    this.theme = theme;
    this.points = points;
    this.groundElev = groundElev ?? (() => 0);
    this.nightStyle = theme === "monaco-night" || theme === "neon";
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
    // Lit scenery meshes (ported theme builders) need light. Sprites ignore
    // lights, so the existing billboard layer is not affected.
    const hemi = new THREE.HemisphereLight(0xffffff, 0x3a4030, this.nightStyle ? 0.9 : 1.35);
    const sun = new THREE.DirectionalLight(0xfff1d6, this.nightStyle ? 0.8 : 1.5);
    sun.position.set(0.45, 1, 0.35);
    this.scene.add(hemi);
    this.scene.add(sun);
    this.loadTextures();
  }

  /** Rebuild the roadside dressing when the circuit changes. */
  setTheme(theme: string, points: readonly RacingEnvironmentPoint[]): void {
    this.theme = theme;
    this.points = points;
    this.rebuild();
  }

  /** Road / shoulder / kerb / crosswalk / finish-line art from the renderer. */
  setRoadTextures(textures: RoadTextureSet): void {
    this.roadTextures = textures;
    for (const map of Object.values(this.roadMaps)) map?.dispose();
    this.roadMaps = {
      track: this.textureFromPixels(textures.track),
      grass: this.textureFromPixels(textures.grass),
      deck: this.textureFromPixels(textures.deck),
      curb: this.textureFromPixels(textures.curb),
    };
    this.rebuild();
  }

  private textureFromPixels(pixels?: RoadPixels): THREE.Texture | undefined {
    if (!pixels) return undefined;
    const count = pixels.size * pixels.size;
    const rgba = new Uint8Array(count * 4);
    for (let i = 0, j = 0; i < count; i++, j += 4) {
      rgba[j] = pixels.data[i * 3];
      rgba[j + 1] = pixels.data[i * 3 + 1];
      rgba[j + 2] = pixels.data[i * 3 + 2];
      rgba[j + 3] = 255;
    }
    const texture = new THREE.DataTexture(rgba, pixels.size, pixels.size, THREE.RGBAFormat);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  }

  private static geometry(positions: number[], normals: number[], uvs: number[], indices: number[], colors?: number[]): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    if (normals.length) geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    if (uvs.length) geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    if (colors) geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    return geo;
  }

  private roadMaterial(params: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial {
    const material = new THREE.MeshLambertMaterial(params);
    this.roadMaterials.push(material);
    return material;
  }

  /** Track ribbon, shoulders, kerbs, crosswalks and finish line — replaces the
   *  renderer's raw-vertex builders. Same points, heights, banking and UVs. */
  private buildRoadMeshes(): void {
    const pts = this.points;
    if (pts.length < 2) return;
    const n = pts.length;
    const cumLen: number[] = [];
    let acc = 0;
    for (let i = 0; i < n; i++) {
      cumLen.push(acc);
      const cp = pts[i];
      const cn = pts[(i + 1) % n];
      acc += Math.hypot(cn.x - cp.x, cn.z - cp.z);
    }
    const totalLen = acc || 1;
    const trackPos: number[] = [], trackNrm: number[] = [], trackUv: number[] = [], trackIdx: number[] = [];
    const shPos: number[] = [], shNrm: number[] = [], shUv: number[] = [], shIdx: number[] = [];
    const curbPos: number[] = [], curbNrm: number[] = [], curbUv: number[] = [], curbIdx: number[] = [];
    const TRACK_MARK_TILE = this.lowQuality ? 28 : 24;
    const TRACK_GRASS_TILE = this.lowQuality ? 15 : 12;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const next = pts[(i + 1) % n];
      const ppx = -p.dirZ, ppz = p.dirX;
      const npx = -next.dirZ, npz = next.dirX;
      const hw = p.width / 2, hwN = next.width / 2;
      const ui = cumLen[i] / TRACK_MARK_TILE;
      const uiN = cumLen[(i + 1) % n] / TRACK_MARK_TILE;
      const py = p.y, ny = next.y;
      const bank = p.bank ?? 0, bankN = next.bank ?? 0;
      const edgeY = (side: number, width: number, y: number, slope: number) => y + slope * side * width;
      // Road ribbon.
      trackPos.push(
        p.x + ppx * hw, edgeY(1, hw, py, bank), p.z + ppz * hw,
        next.x + npx * hwN, edgeY(1, hwN, ny, bankN), next.z + npz * hwN,
        p.x, py, p.z,
        next.x, ny, next.z,
        p.x - ppx * hw, edgeY(-1, hw, py, bank), p.z - ppz * hw,
        next.x - npx * hwN, edgeY(-1, hwN, ny, bankN), next.z - npz * hwN,
      );
      for (let k = 0; k < 6; k++) trackNrm.push(0, 1, 0);
      trackUv.push(ui, 0, uiN, 0, ui, 0.5, uiN, 0.5, ui, 1, uiN, 1);
      const vi = i * 6;
      trackIdx.push(vi, vi + 1, vi + 2, vi + 2, vi + 1, vi + 3, vi + 2, vi + 3, vi + 5, vi + 2, vi + 5, vi + 4);
      // Shoulder bands.
      const shoulderW = this.theme === "golden" ? 5 : 14;
      const gu = cumLen[i] / TRACK_GRASS_TILE;
      const guN = cumLen[(i + 1) % n] / TRACK_GRASS_TILE;
      shPos.push(
        p.x + ppx * hw, py - 0.2 + bank * hw, p.z + ppz * hw,
        next.x + npx * hwN, ny - 0.2 + bankN * hwN, next.z + npz * hwN,
        p.x + ppx * (hw + shoulderW), py - 0.2 + bank * hw, p.z + ppz * (hw + shoulderW),
        next.x + npx * (hwN + shoulderW), ny - 0.2 + bankN * hwN, next.z + npz * (hwN + shoulderW),
        p.x - ppx * hw, py - 0.2 - bank * hw, p.z - ppz * hw,
        next.x - npx * hwN, ny - 0.2 - bankN * hwN, next.z - npz * hwN,
        p.x - ppx * (hw + shoulderW), py - 0.2 - bank * hw, p.z - ppz * (hw + shoulderW),
        next.x - npx * (hwN + shoulderW), ny - 0.2 - bankN * hwN, next.z - npz * (hwN + shoulderW),
      );
      for (let k = 0; k < 8; k++) shNrm.push(0, 1, 0);
      shUv.push(gu, 0, guN, 0, gu, 2.5, guN, 2.5, gu, 0, guN, 0, gu, 2.5, guN, 2.5);
      const si = i * 8;
      shIdx.push(si, si + 1, si + 2, si + 2, si + 1, si + 3, si + 4, si + 5, si + 6, si + 6, si + 5, si + 7);
      // Kerb band (rumble strip + gutter).
      const CURB_TILE = 6;
      const bandW = 1.3 + 1.2;
      const bandTop = 0.02;
      const cu = cumLen[i] / CURB_TILE;
      const cuN = cumLen[(i + 1) % n] / CURB_TILE;
      const ci0 = curbPos.length / 3;
      for (const side of [1, -1] as const) {
        const dx = side === 1 ? ppx : -ppx, dz = side === 1 ? ppz : -ppz;
        const dxN = side === 1 ? npx : -npx, dzN = side === 1 ? npz : -npz;
        curbPos.push(
          p.x + dx * hw, py + bandTop + bank * side * hw, p.z + dz * hw,
          next.x + dxN * hwN, ny + bandTop + bankN * side * hwN, next.z + dzN * hwN,
          p.x + dx * (hw + bandW), py + bandTop + bank * side * (hw + bandW), p.z + dz * (hw + bandW),
          next.x + dxN * (hwN + bandW), ny + bandTop + bankN * side * (hwN + bandW), next.z + dzN * (hwN + bandW),
        );
        for (let k = 0; k < 4; k++) curbNrm.push(0, 1, 0);
        curbUv.push(cu, 0, cuN, 0, cu, 1, cuN, 1);
      }
      curbIdx.push(ci0, ci0 + 1, ci0 + 2, ci0 + 2, ci0 + 1, ci0 + 3, ci0 + 4, ci0 + 5, ci0 + 6, ci0 + 6, ci0 + 5, ci0 + 7);
    }
    const trackMat = this.wrapFog(this.roadMaterial({ map: this.roadMaps.track, color: 0xffffff }));
    this.group.add(new THREE.Mesh(RacingThreeEnvironment.geometry(trackPos, trackNrm, trackUv, trackIdx), trackMat));
    const shoulderMap = this.theme === "golden" ? this.roadMaps.deck : this.roadMaps.grass;
    const shoulderMat = this.wrapFog(this.roadMaterial({ map: shoulderMap, color: 0xffffff }));
    this.group.add(new THREE.Mesh(RacingThreeEnvironment.geometry(shPos, shNrm, shUv, shIdx), shoulderMat));
    const curbMat = this.wrapFog(this.roadMaterial({ map: this.roadMaps.curb, color: 0xffffff }));
    this.group.add(new THREE.Mesh(RacingThreeEnvironment.geometry(curbPos, curbNrm, curbUv, curbIdx), curbMat));
    this.buildFinishLine();
    if (this.theme === "monaco" || this.theme === "monaco-night") this.buildCrosswalks(totalLen);
  }

  private wrapFog(material: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
    material.fog = true;
    return material;
  }

  private finishLineSurface(distFromStart: number): { y: number; bank: number } {
    const pts = this.points;
    const n = pts.length;
    const start = pts[0];
    if (!n) return { y: 0, bank: 0 };
    if (distFromStart >= 0) {
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];
        const seg = Math.hypot(b.x - a.x, b.z - a.z) || 0.001;
        if (acc + seg >= distFromStart) {
          const f = (distFromStart - acc) / seg;
          return { y: a.y + (b.y - a.y) * f, bank: (a.bank ?? 0) + ((b.bank ?? 0) - (a.bank ?? 0)) * f };
        }
        acc += seg;
      }
      return { y: start.y, bank: start.bank ?? 0 };
    }
    let d = -distFromStart;
    for (let i = n - 1; i >= 0; i--) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const seg = Math.hypot(b.x - a.x, b.z - a.z) || 0.001;
      if (seg >= d) {
        const f = seg > 0.0001 ? d / seg : 0;
        return { y: b.y + (a.y - b.y) * f, bank: (b.bank ?? 0) + ((a.bank ?? 0) - (b.bank ?? 0)) * f };
      }
      d -= seg;
    }
    return { y: start.y, bank: start.bank ?? 0 };
  }

  private buildFinishLine(): void {
    const pts = this.points;
    const p = pts[0];
    const next = pts[1];
    const ppx = -p.dirZ, ppz = p.dirX;
    const hw = p.width / 2;
    const segLen = Math.hypot(next.x - p.x, next.z - p.z) || 1;
    const nx = (next.x - p.x) / segLen;
    const nz = (next.z - p.z) / segLen;
    const bandLen = Math.min(13, segLen * 3.5);
    const bandStart = -4.5;
    const pos: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [];
    const cols = 12, rows = 8;
    for (let r = 0; r < rows; r++) {
      const f0 = bandStart + (r / rows) * bandLen;
      const f1 = bandStart + ((r + 1) / rows) * bandLen;
      const e0 = this.finishLineSurface(f0);
      const e1 = this.finishLineSurface(f1);
      for (let c = 0; c < cols; c++) {
        const shade = (r + c) % 2 === 0 ? 1.0 : 0.07;
        const lat0 = (c / cols * 2 - 1) * hw;
        const lat1 = ((c + 1) / cols * 2 - 1) * hw;
        const b = pos.length / 3;
        pos.push(
          p.x + ppx * lat0 + nx * f0, e0.y + e0.bank * lat0 + 0.02, p.z + ppz * lat0 + nz * f0,
          p.x + ppx * lat1 + nx * f0, e0.y + e0.bank * lat1 + 0.02, p.z + ppz * lat1 + nz * f0,
          p.x + ppx * lat1 + nx * f1, e1.y + e1.bank * lat1 + 0.02, p.z + ppz * lat1 + nz * f1,
          p.x + ppx * lat0 + nx * f1, e1.y + e1.bank * lat0 + 0.02, p.z + ppz * lat0 + nz * f1,
        );
        for (let k = 0; k < 4; k++) { nrm.push(0, 1, 0); col.push(shade, shade, shade); }
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    }
    const mat = this.wrapFog(this.roadMaterial({ vertexColors: true }));
    this.group.add(new THREE.Mesh(RacingThreeEnvironment.geometry(pos, nrm, [], idx, col), mat));
  }

  private buildCrosswalks(totalLen: number): void {
    const pts = this.points;
    const n = pts.length;
    const frameAt = (d: number) => {
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];
        const seg = Math.hypot(b.x - a.x, b.z - a.z) || 0.001;
        if (acc + seg >= d) {
          const f = (d - acc) / seg;
          const tx = (b.x - a.x) / seg, tz = (b.z - a.z) / seg;
          return {
            x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f,
            px: -tz, pz: tx,
            y: a.y + (b.y - a.y) * f,
            bank: (a.bank ?? 0) + ((b.bank ?? 0) - (a.bank ?? 0)) * f,
            hw: (a.width + (b.width - a.width) * f) / 2,
          };
        }
        acc += seg;
      }
      return null;
    };
    const pos: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [];
    const CROSSWALK_GAP = 210, bandLen = 4.5, stripes = 9;
    for (let d = CROSSWALK_GAP; d < totalLen - CROSSWALK_GAP; d += CROSSWALK_GAP) {
      const f0 = frameAt(d);
      const f1 = frameAt(d + bandLen);
      if (!f0 || !f1) continue;
      for (let c = 0; c < stripes; c++) {
        const shade = c % 2 === 0 ? 1.0 : 0.1;
        const lat0 = (c / stripes * 2 - 1) * f0.hw;
        const lat1 = ((c + 1) / stripes * 2 - 1) * f0.hw;
        const b = pos.length / 3;
        pos.push(
          f0.x + f0.px * lat0, f0.y + f0.bank * lat0 + 0.02, f0.z + f0.pz * lat0,
          f0.x + f0.px * lat1, f0.y + f0.bank * lat1 + 0.02, f0.z + f0.pz * lat1,
          f1.x + f1.px * lat1, f1.y + f1.bank * lat1 + 0.02, f1.z + f1.pz * lat1,
          f1.x + f1.px * lat0, f1.y + f1.bank * lat0 + 0.02, f1.z + f1.pz * lat0,
        );
        for (let k = 0; k < 4; k++) { nrm.push(0, 1, 0); col.push(shade, shade, shade); }
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    }
    if (!idx.length) return;
    const mat = this.wrapFog(this.roadMaterial({ vertexColors: true }));
    this.group.add(new THREE.Mesh(RacingThreeEnvironment.geometry(pos, nrm, [], idx, col), mat));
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

    // Road meshes exist on every theme, including ones with no sprite dressing.
    this.roadBuilt = false;
    this.buildRoadMeshes();
    this.roadBuilt = true;
    // A tunnel full of floating trees would look wrong; the underwater circuit
    // keeps its own bioluminescent scenery. Scorched and icy circuits get rocks.
    if (this.theme === "underwater") { this.built = true; return; }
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
    // Static theme scenery ported from the raw-vertex renderer. More themes
    // move here stage by stage; each one replaces its old add*Scenery builder.
    if (this.theme === "default") placed += this.buildForestScenery();
    if (this.theme === "neon") placed += this.buildNeonScenery();
    if (this.theme === "volcano") placed += this.buildVolcanoScenery();
    if (this.theme === "amazon") {
      this.buildAmazonGround();
      placed += this.buildAmazonScenery();
    }
    if (this.theme === "mushroom") placed += this.buildMushroomScenery();
    this.built = placed > 0 || this.roadBuilt;
  }

  private elevationAt(x: number, z: number): number {
    return this.groundElev(x, z);
  }

  private meshMaterial(color: number[]): THREE.Material {
    const key = `${color[0].toFixed(3)}|${color[1].toFixed(3)}|${color[2].toFixed(3)}`;
    let material = this.meshMaterials.get(key);
    if (!material) {
      const c = new THREE.Color().setRGB(color[0], color[1], color[2]);
      material = new THREE.MeshLambertMaterial({ color: c, flatShading: true });
      this.meshMaterials.set(key, material);
    }
    return material;
  }

  private addMesh(geometry: THREE.BufferGeometry, color: number[], x: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.meshMaterial(color));
    mesh.position.set(x, y + this.elevationAt(x, z), z);
    this.group.add(mesh);
    return mesh;
  }

  /** Same call shape as the old raw-vertex addCylinder: y is the base. */
  private addCylinder(x: number, y: number, z: number, radius: number, height: number, segments: number, color: number[]): void {
    const geometry = new THREE.CylinderGeometry(radius, radius, height, Math.max(3, segments));
    this.addMesh(geometry, color, x, y + height / 2, z);
  }

  /** Same call shape as the old raw-vertex addCone: y is the base, apex at y+height. */
  private addCone(x: number, y: number, z: number, radius: number, height: number, segments: number, color: number[]): void {
    const geometry = new THREE.ConeGeometry(radius, height, Math.max(3, segments));
    this.addMesh(geometry, color, x, y + height / 2, z);
  }

  private addSphere(x: number, y: number, z: number, radius: number, segments: number, color: number[]): void {
    const geometry = new THREE.SphereGeometry(radius, Math.max(4, segments), Math.max(3, Math.floor(segments / 2)));
    this.addMesh(geometry, color, x, y, z);
  }

  private unlitMaterial(color: number[]): THREE.MeshBasicMaterial {
    const c = new THREE.Color().setRGB(color[0], color[1], color[2]);
    const material = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide });
    this.roadMaterials.push(material);
    return material;
  }

  private addQuad(a: number[], b: number[], c: number[], d: number[], color: number[]): void {
    const pos = [...a, ...b, ...c, ...a, ...c, ...d];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    this.group.add(new THREE.Mesh(geo, this.unlitMaterial(color)));
  }

  private addBox(cx: number, cy: number, cz: number, l: number, h: number, w: number, color: number[], rotY = 0): void {
    const geo = new THREE.BoxGeometry(l, h, w);
    const mesh = new THREE.Mesh(geo, this.unlitMaterial(color));
    mesh.position.set(cx, cy + this.elevationAt(cx, cz), cz);
    if (rotY) mesh.rotation.y = rotY;
    this.group.add(mesh);
  }

  private addOrientedBox(cx: number, cy: number, cz: number, len: number, h: number, wid: number, dirX: number, dirZ: number, color: number[]): void {
    const dl = Math.hypot(dirX, dirZ) || 1;
    this.addBox(cx, cy, cz, len, h, wid, color, Math.atan2(-dirZ / dl, dirX / dl));
  }

  private addWindowQuad(cx: number, cy: number, cz: number, w: number, h: number, nx: number, nz: number, color: number[]): void {
    const hw = w / 2;
    const rx = nz, rz = -nx;
    this.addQuad(
      [cx - rx * hw, cy, cz - rz * hw],
      [cx + rx * hw, cy, cz + rz * hw],
      [cx + rx * hw, cy + h, cz + rz * hw],
      [cx - rx * hw, cy + h, cz - rz * hw],
      color,
    );
  }

  private addStrut(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, color: number[]): void {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1;
    const geo = new THREE.CylinderGeometry(t, t, len, 5);
    const mesh = new THREE.Mesh(geo, this.unlitMaterial(color));
    const elevA = this.elevationAt(ax, az);
    const elevB = this.elevationAt(bx, bz);
    mesh.position.set((ax + bx) / 2, (ay + elevA + by + elevB) / 2, (az + bz) / 2);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, by - ay + (elevB - elevA), dz).normalize());
    this.group.add(mesh);
  }

  private addTri(a: number[], b: number[], c: number[], color: number[]): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
    geo.setIndex([0, 1, 2]);
    geo.computeVertexNormals();
    this.group.add(new THREE.Mesh(geo, this.unlitMaterial(color)));
  }

  private addEllipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, segments: number, color: number[]): void {
    const geo = new THREE.SphereGeometry(1, Math.max(4, segments), Math.max(3, Math.floor(segments / 2)));
    const mesh = new THREE.Mesh(geo, this.meshMaterial(color));
    mesh.position.set(cx, cy + this.elevationAt(cx, cz), cz);
    mesh.scale.set(rx, ry, rz);
    this.group.add(mesh);
  }

  private addGroundQuad(a: number[], b: number[], c: number[], d: number[], color: number[], y = -0.26): void {
    const pos: number[] = [];
    for (const point of [a, b, c, a, c, d]) {
      pos.push(point[0], y + this.elevationAt(point[0], point[2]), point[2]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    this.group.add(new THREE.Mesh(geo, this.unlitMaterial(color)));
  }

  /** Mossy-rock cave arch the road drives through: a short open tube over the
   *  road, dark inside and green rock outside. */
  private addCaveTunnel(cx: number, cz: number, dirX: number, dirZ: number, roadHalfWidth: number): void {
    const nx = -dirZ, nz = dirX;
    const R = roadHalfWidth + 5.5;
    const r = 3.6;
    const segT = 18;
    const segP = 12;
    const rock = [0.34, 0.52, 0.28];
    const cave = [0.055, 0.07, 0.055];
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const stride = segP + 1;
    for (let i = 0; i <= segT; i++) {
      const t = (i / segT) * Math.PI * 2;
      const ct = Math.cos(t), st = Math.sin(t);
      const rx = nx * ct, ry = st, rz = nz * ct;
      for (let j = 0; j <= segP; j++) {
        const p = (j / segP) * Math.PI * 2;
        const cp = Math.cos(p), sp = Math.sin(p);
        const px = cx + nx * ct * R + rx * r * cp + dirX * r * sp;
        const py = ry * R + ry * r * cp;
        const pz = cz + nz * ct * R + rz * r * cp + dirZ * r * sp;
        const c = cp >= 0 ? rock : cave;
        positions.push(px, py + this.elevationAt(px, pz), pz);
        colors.push(c[0], c[1], c[2]);
      }
    }
    for (let i = 0; i < segT; i++) {
      for (let j = 0; j < segP; j++) {
        const a0 = i * stride + j;
        const b0 = a0 + 1;
        const c0 = a0 + stride;
        const d0 = c0 + 1;
        indices.push(a0, b0, c0, c0, b0, d0);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    this.roadMaterials.push(material);
    this.group.add(new THREE.Mesh(geo, material));
  }

  private addMarioTree(x: number, z: number, s: number): void {
    const trunk = [0.45, 0.28, 0.14];
    const leafLight = [0.2, 0.72, 0.28];
    const leafDark = [0.12, 0.55, 0.2];
    this.addCylinder(x, 0, z, 0.5 * s, 2.6 * s, 6, trunk);
    this.addSphere(x, 3.6 * s, z, 2.5 * s, 8, leafDark);
    this.addSphere(x - 1.1 * s, 4.6 * s, z, 1.8 * s, 8, leafLight);
    this.addSphere(x + 1.1 * s, 4.6 * s, z, 1.8 * s, 8, leafLight);
    this.addSphere(x, 5.3 * s, z, 2.0 * s, 8, leafLight);
  }

  private addAmazonTree(x: number, z: number, s: number): void {
    const lean = (Math.random() - 0.5) * 0.5;
    const trunkH = 3.4 * s;
    this.addCylinder(x, 0, z, 0.2 * s, trunkH, 5, [0.34, 0.2, 0.08]);
    const kinkX = x + lean * 0.4, kinkZ = z + lean * 0.3;
    this.addCylinder(kinkX, trunkH * 0.72, kinkZ, 0.14 * s, trunkH * 0.28, 5, [0.28, 0.16, 0.07]);
    const topX = kinkX + lean * 0.5, topZ = kinkZ + lean * 0.4;
    const r = (1.25 + Math.random() * 0.7) * s;
    const greens = [[0.06, 0.32, 0.08], [0.09, 0.38, 0.1], [0.07, 0.28, 0.09], [0.12, 0.42, 0.12]];
    const c0 = greens[Math.floor(Math.random() * greens.length)];
    const c1 = greens[Math.floor(Math.random() * greens.length)];
    this.addSphere(topX, trunkH + r * 0.4, topZ, r, 6, c0);
    this.addSphere(topX + r * 0.5, trunkH + r * 0.58, topZ + r * 0.2, r * 0.8, 5, c1);
    this.addSphere(topX - r * 0.45, trunkH + r * 0.52, topZ - r * 0.25, r * 0.74, 5, c1);
    this.addSphere(topX, trunkH + r * 0.9, topZ, r * 0.58, 5, c0);
  }

  private addFern(x: number, z: number, s: number): void {
    const fernCol = [0.12, 0.4, 0.1];
    this.addCone(x, 0.5 * s, z, 0.95 * s, 1.15 * s, 4, fernCol);
    this.addCone(x + 0.85 * s, 0.45 * s, z + 0.32 * s, 0.62 * s, 0.85 * s, 4, fernCol);
    this.addCone(x - 0.75 * s, 0.45 * s, z - 0.26 * s, 0.56 * s, 0.78 * s, 4, fernCol);
  }

  private addHangingVine(x: number, z: number, len: number): void {
    const vineCol = [0.15, 0.28, 0.09];
    this.addStrut(x, 6.5, z, x, 6.5 - len, z, 0.06, vineCol);
    this.addSphere(x, 6.5 - len, z, 0.15, 4, [0.2, 0.36, 0.13]);
  }

  private addDeadTree(x: number, z: number, s: number): void {
    const bark = [0.35, 0.27, 0.18];
    const h = (2.4 + Math.random() * 1.4) * s;
    this.addCylinder(x, 0, z, 0.12 * s, h, 5, bark);
    const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      const by = h * (0.45 + Math.random() * 0.4);
      const bl = (0.4 + Math.random() * 0.7) * s;
      this.addStrut(x, by, z, x + Math.cos(a) * bl, by + bl * 0.3, z + Math.sin(a) * bl, 0.06 * s, bark);
    }
  }

  private addWatchtower(x: number, z: number, dirX: number, dirZ: number): void {
    const wood = [0.3, 0.24, 0.16];
    const roof = [0.2, 0.16, 0.12];
    const ppx = -dirZ, ppz = dirX;
    const h = 6.5;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      this.addCylinder(x + ppx * sx * 0.8, 0, z + ppz * sz * 0.8, 0.09, h, 4, wood);
    }
    this.addBox(x, h - 0.2, z, 2.4, 0.12, 2.4, wood);
    this.addBox(x, h + 0.6, z, 2.0, 1.3, 2.0, roof);
    this.addCone(x, h + 1.4, z, 1.6, 0.9, 4, [0.16, 0.13, 0.1]);
  }

  private addLavaCrack(x: number, z: number, dirX: number, dirZ: number, len: number): void {
    const ppx = -dirZ, ppz = dirX;
    const segs = 5;
    for (let i = 0; i < segs; i++) {
      const f0 = -0.5 + i / segs;
      const f1 = -0.5 + (i + 1) / segs;
      const w = 0.06 + Math.random() * 0.1;
      const glow = [1.0, 0.4 + Math.random() * 0.25, 0.1];
      const x0 = x + dirX * len * f0 + ppx * (Math.random() - 0.5) * 0.3;
      const z0 = z + dirZ * len * f0 + ppz * (Math.random() - 0.5) * 0.3;
      const x1 = x + dirX * len * f1 + ppx * (Math.random() - 0.5) * 0.3;
      const z1 = z + dirZ * len * f1 + ppz * (Math.random() - 0.5) * 0.3;
      this.addQuad(
        [x0 - ppx * w, 0.02, z0 - ppz * w],
        [x1 - ppx * w, 0.02, z1 - ppz * w],
        [x1 + ppx * w, 0.02, z1 + ppz * w],
        [x0 + ppx * w, 0.02, z0 + ppz * w], glow);
    }
  }

  /** Volcano caldera theme: basalt plain, cinder cones, column clusters, steam
   *  vents, boulders, dead trees, watchtower and glowing lava cracks. */
  private buildVolcanoScenery(): number {
    const pts = this.points;
    if (pts.length === 0) return 0;
    let placed = 0;
    this.addQuad([-900, -0.4, -900], [900, -0.4, -900], [900, -0.4, 900], [-900, -0.4, 900], [0.1, 0.065, 0.07]);
    const rock = [[0.16, 0.12, 0.11], [0.2, 0.14, 0.12], [0.13, 0.1, 0.1], [0.24, 0.17, 0.14]];
    let coneIdx = 0;
    for (let i = 0; i < pts.length; i += 6) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      for (const side of [-1, 1]) {
        if (Math.random() < 0.3) continue;
        const dist = p.width / 2 + 46 + Math.random() * 40;
        const cx = p.x + ppx * dist * side;
        const cz = p.z + ppz * dist * side;
        const h = 5 + Math.random() * 9;
        const r = 4 + Math.random() * 5;
        this.addCone(cx, 0, cz, r, h, 9, [0.22, 0.13, 0.1]);
        const topR = r * 0.34;
        this.addQuad(
          [cx - topR, h - 0.18, cz - topR], [cx + topR, h - 0.18, cz - topR],
          [cx + topR, h - 0.18, cz + topR], [cx - topR, h - 0.18, cz + topR],
          [1.0, 0.5, 0.18]);
        placed++;
        if (coneIdx++ > 10) break;
      }
      if (coneIdx > 10) break;
    }
    let colIdx = 0;
    for (let i = 0; i < pts.length; i += 5) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      for (const side of [-1, 1]) {
        if (Math.random() < 0.4) continue;
        const dist = p.width / 2 + 26 + Math.random() * 14;
        const bx = p.x + ppx * dist * side;
        const bz = p.z + ppz * dist * side;
        const n = 3 + Math.floor(Math.random() * 4);
        for (let k = 0; k < n; k++) {
          const ox = bx + (Math.random() - 0.5) * 5;
          const oz = bz + (Math.random() - 0.5) * 5;
          const h = 3 + Math.random() * 6;
          const c = rock[Math.floor(Math.random() * rock.length)];
          this.addCylinder(ox, 0, oz, 0.8 + Math.random() * 0.6, h, 6, c);
          if (Math.random() < 0.5) this.addCylinder(ox, h, oz, 0.9, 0.7, 6, [0.2, 0.15, 0.13]);
        }
        placed++;
        if (colIdx++ > 12) break;
      }
      if (colIdx > 12) break;
    }
    let ventIdx = 0;
    for (let i = 0; i < pts.length; i += 9) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      for (const side of [-1, 1]) {
        if (Math.random() < 0.5) continue;
        const dist = p.width / 2 + 8 + Math.random() * 6;
        const vx = p.x + ppx * dist * side;
        const vz = p.z + ppz * dist * side;
        this.addCylinder(vx, 0.5, vz, 0.3, 1.2, 5, [0.5, 0.45, 0.42]);
        this.addCylinder(vx, 2.2, vz, 0.6, 2.6, 6, [0.68, 0.66, 0.64]);
        placed++;
        if (ventIdx++ > 8) break;
      }
      if (ventIdx > 8) break;
    }
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 90 + Math.random() * 130;
      this.addSphere(Math.cos(a) * dist, 0.3 + Math.random() * 0.3, Math.sin(a) * dist, 0.7 + Math.random() * 1.4, 7, rock[Math.floor(Math.random() * rock.length)]);
      placed++;
    }
    let deadIdx = 0;
    for (let i = 0; i < pts.length; i += (this.lowQuality ? 18 : 9)) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      for (const side of [-1, 1]) {
        if (Math.random() < 0.35) continue;
        const dist = p.width / 2 + 12 + Math.random() * 8;
        this.addDeadTree(p.x + ppx * dist * side, p.z + ppz * dist * side, 0.7 + Math.random() * 0.8);
        placed++;
        if (deadIdx++ > (this.lowQuality ? 16 : 34)) break;
      }
      if (deadIdx > (this.lowQuality ? 16 : 34)) break;
    }
    {
      const p = pts[Math.floor(pts.length * 0.65)];
      const ppx = -p.dirZ, ppz = p.dirX;
      const side = Math.random() < 0.5 ? -1 : 1;
      const dist = p.width / 2 + 44 + Math.random() * 16;
      this.addWatchtower(p.x + ppx * dist * side, p.z + ppz * dist * side, p.dirX, p.dirZ);
      placed++;
    }
    let crackIdx = 0;
    for (let i = 0; i < pts.length; i += (this.lowQuality ? 20 : 10)) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      const side = (i / 10) % 2 === 0 ? -1 : 1;
      const dist = p.width / 2 + 2.4 + Math.random() * 2;
      this.addLavaCrack(p.x + ppx * dist * side, p.z + ppz * dist * side, ppx * side, ppz * side, 2 + Math.random() * 2.5);
      placed++;
      if (crackIdx++ > (this.lowQuality ? 24 : 50)) break;
    }
    return placed;
  }

  /** Amazon rainforest theme: dense canopy, ferns, vines, canopy tunnels,
   *  river and bridge, Mayan ruin, crashed biplane, camp and emergent trees. */
  private buildAmazonGround(): void {
    const pts = this.points;
    const floorA = [0.13, 0.21, 0.09];
    const floorB = [0.11, 0.18, 0.08];
    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      const n = pts[(i + 1) % pts.length];
      const ppx = -p.dirZ, ppz = p.dirX;
      const npx = -n.dirZ, npz = n.dirX;
      const col = i % 2 === 0 ? floorA : floorB;
      for (const side of [-1, 1]) {
        this.addGroundQuad(
          [p.x + ppx * (p.width / 2 + 14) * side, -0.26, p.z + ppz * (p.width / 2 + 14) * side],
          [n.x + npx * (n.width / 2 + 14) * side, -0.26, n.z + npz * (n.width / 2 + 14) * side],
          [n.x + npx * (n.width / 2 + 120) * side, -0.26, n.z + npz * (n.width / 2 + 120) * side],
          [p.x + ppx * (p.width / 2 + 120) * side, -0.26, p.z + ppz * (p.width / 2 + 120) * side],
          col);
      }
    }
  }

  private buildAmazonScenery(): number {
    const pts = this.points;
    if (pts.length === 0) return 0;
    let placed = 0;
    const TAU = Math.PI * 2;
    let treeIdx = 0;
    const treeCap = this.lowQuality ? 56 : 88;
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      for (const side of [-1, 1]) {
        const dist = p.width / 2 + 12 + Math.random() * 18;
        const tx = p.x + ppx * dist * side + (Math.random() - 0.5) * 6;
        const tz = p.z + ppz * dist * side + (Math.random() - 0.5) * 6;
        this.addAmazonTree(tx, tz, 0.85 + Math.random() * 0.8);
        placed++;
        if (treeIdx++ > treeCap) break;
      }
      if (treeIdx > treeCap) break;
    }
    let fernIdx = 0;
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      const dist = p.width / 2 + 12 + Math.random() * 24;
      const side = (i / 2) % 2 === 0 ? -1 : 1;
      const fx = p.x + ppx * dist * side + (Math.random() - 0.5) * 8;
      const fz = p.z + ppz * dist * side + (Math.random() - 0.5) * 8;
      if (Math.random() < 0.55) this.addFern(fx, fz, 0.8 + Math.random() * 0.8);
      else this.addSphere(fx, 0.6, fz, 0.6 + Math.random() * 0.5, 5, [0.14, 0.42, 0.12]);
      placed++;
      if (fernIdx++ > (this.lowQuality ? 38 : 62)) break;
    }
    let vineIdx = 0;
    for (let i = 0; i < pts.length; i += (this.lowQuality ? 14 : 7)) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      const side = (i / 7) % 2 === 0 ? -1 : 1;
      const vx = p.x + ppx * (p.width / 2 + 3 + Math.random() * 4) * side;
      const vz = p.z + ppz * (p.width / 2 + 3 + Math.random() * 4) * side;
      this.addHangingVine(vx, vz, 2 + Math.random() * 2.5);
      placed++;
      if (vineIdx++ > (this.lowQuality ? 14 : 30)) break;
    }
    const tunnelCount = this.lowQuality ? 2 : 3;
    for (let k = 0; k < tunnelCount; k++) {
      const frac = (k + 0.5) / tunnelCount;
      const ci = Math.floor(frac * pts.length) % pts.length;
      if (ci < pts.length * 0.08 || ci > pts.length * 0.92) continue;
      const p = pts[ci];
      this.addCaveTunnel(p.x, p.z, p.dirX, p.dirZ, p.width / 2);
      const ppx = -p.dirZ, ppz = p.dirX;
      for (let v = 0; v < 5; v++) {
        const t = 0.15 + Math.random() * 0.7;
        this.addHangingVine(
          p.x + ppx * (t * 2 - 1) * (p.width / 2 + 5.5),
          p.z + ppz * (t * 2 - 1) * (p.width / 2 + 5.5),
          1.5 + Math.random() * 2);
      }
      placed++;
    }
    const riverCol = [0.1, 0.32, 0.3];
    this.addQuad([-260, -0.32, -26], [260, -0.32, -26], [260, -0.32, 26], [-260, -0.32, 26], riverCol);
    for (let k = -4; k <= 4; k++) {
      const bz = k * 6.5;
      this.addOrientedBox(0, 0.5, bz, 3.6, 0.2, 6.2, 0, 1, [0.42, 0.28, 0.13]);
    }
    for (const side of [-1, 1]) {
      for (let k = -4; k <= 4; k++) {
        this.addCylinder(side * 1.7, 1.0, k * 6.5, 0.07, 1.7, 5, [0.32, 0.22, 0.11]);
      }
    }
    this.addBox(-272, 6, 0, 8, 12, 54, [0.2, 0.28, 0.16]);
    this.addQuad([-268, 10, -24], [-264, 10, -24], [-264, 0.1, -24], [-268, 0.1, -24], [0.85, 0.95, 1.0]);
    this.addQuad([-268, 10, 24], [-264, 10, 24], [-264, 0.1, 24], [-268, 0.1, 24], [0.85, 0.95, 1.0]);
    this.addQuad([-268, 10, -2], [-264, 10, -2], [-264, 0.1, -2], [-268, 0.1, -2], [0.8, 0.92, 0.97]);
    const tx = 150, tz = -150;
    const stone = [0.62, 0.58, 0.48];
    const stoneDark = [0.48, 0.44, 0.36];
    const moss = [0.32, 0.44, 0.22];
    this.addBox(tx, 1.2, tz, 26, 2.4, 26, stone);
    this.addBox(tx, 2.9, tz, 18, 2.0, 18, stoneDark);
    this.addBox(tx, 4.5, tz, 11, 1.8, 11, stone);
    this.addBox(tx + 6.4, 1.0, tz, 5.2, 0.5, 8, stoneDark);
    this.addBox(tx, 6.1, tz, 3, 1.2, 3, stoneDark);
    this.addSphere(tx, 7.3, tz, 1.1, 8, stoneDark);
    this.addBox(tx - 0.4, 7.3, tz + 0.92, 0.36, 0.3, 0.2, [0.15, 0.13, 0.1]);
    this.addBox(tx + 0.4, 7.3, tz + 0.92, 0.36, 0.3, 0.2, [0.15, 0.13, 0.1]);
    for (let k = 0; k < 7; k++) {
      const a = Math.random() * TAU;
      const r = 15 + Math.random() * 12;
      this.addBox(tx + Math.cos(a) * r, 0.4, tz + Math.sin(a) * r, 1.7, 0.8, 1.7, moss);
    }
    const px = -170, pz = 190;
    const canvas = [0.55, 0.42, 0.22];
    this.addOrientedBox(px, 1.2, pz, 8, 0.9, 1.4, 1, 0, canvas);
    this.addOrientedBox(px, 1.75, pz, 10, 0.12, 3.4, 1, 0, [0.52, 0.5, 0.32]);
    this.addOrientedBox(px, 2.45, pz, 9, 0.1, 3.0, 1, 0, [0.52, 0.5, 0.32]);
    this.addOrientedBox(px - 4.4, 2.0, pz, 1.2, 1.2, 1.2, 1, 0, [0.3, 0.26, 0.14]);
    this.addCone(px - 4.95, 2.0, pz, 0.5, 0.85, 6, [0.2, 0.18, 0.1]);
    this.addOrientedBox(px + 4.1, 1.85, pz, 1.3, 0.08, 2.4, 1, 0, canvas);
    const campX = 205, campZ = 88;
    this.addCone(campX, 1.3, campZ, 2.2, 2.6, 6, [0.42, 0.48, 0.26]);
    this.addCone(campX + 4, 1.1, campZ + 2, 1.8, 2.2, 6, [0.38, 0.44, 0.24]);
    this.addBox(campX + 2.2, 0.5, campZ - 2, 1.6, 1.0, 1.4, [0.5, 0.36, 0.18]);
    this.addBox(campX - 2.4, 0.5, campZ - 1.6, 1.2, 0.9, 1.1, [0.42, 0.3, 0.16]);
    this.addCylinder(campX + 0.5, 0.12, campZ + 3, 0.7, 0.24, 7, [0.3, 0.24, 0.14]);
    this.addCone(campX + 0.5, 0.6, campZ + 3, 0.28, 0.7, 6, [0.95, 0.6, 0.2]);
    const emergentCount = this.lowQuality ? 4 : 6;
    for (let k = 0; k < emergentCount; k++) {
      const a = (k / emergentCount) * TAU + Math.random() * 0.4;
      const r = 258 + Math.random() * 40;
      const gx = Math.cos(a) * r;
      const gz = Math.sin(a) * r;
      const s = 2.2 + Math.random() * 0.8;
      this.addCylinder(gx, 0, gz, 0.5 * s, 9 * s, 6, [0.38, 0.24, 0.09]);
      this.addSphere(gx, 9.4 * s, gz, 3.3 * s, 6, [0.07, 0.28, 0.07]);
      this.addSphere(gx + 1.5 * s, 10.8 * s, gz + 0.8 * s, 2.1 * s, 6, [0.11, 0.36, 0.09]);
      this.addSphere(gx - 1.2 * s, 10.4 * s, gz - 1.0 * s, 1.9 * s, 6, [0.09, 0.31, 0.08]);
      placed++;
    }
    return placed;
  }

  /** Mushroom Castle theme: grass courtyard lawn, brick wall, giant Moat and
   *  keep with towers, round trees, bushes, ? blocks, cave arches and hills. */
  private buildMushroomScenery(): number {
    const pts = this.points;
    if (pts.length === 0) return 0;
    let placed = 0;
    const TAU = Math.PI * 2;
    this.addQuad([-900, -0.4, -900], [900, -0.4, -900], [900, -0.4, 900], [-900, -0.4, 900], [0.26, 0.58, 0.22]);
    const stone = [0.82, 0.75, 0.62];
    const stoneDark = [0.66, 0.6, 0.48];
    const brick = [0.62, 0.36, 0.2];
    const cream = [0.92, 0.88, 0.8];
    const water = [0.2, 0.55, 0.85];
    const roofRed = [0.68, 0.22, 0.12];
    const gold = [1.0, 0.82, 0.2];
    const wood = [0.5, 0.33, 0.16];
    let wallIdx = 0;
    for (let i = 0; i < pts.length; i += (this.lowQuality ? 5 : 3)) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      const dist = p.width / 2 + 6 + Math.random() * 4;
      const wx = p.x + ppx * dist;
      const wz = p.z + ppz * dist;
      this.addBox(wx, 0.8, wz, 4.2, 1.6, 0.6, brick);
      this.addBox(wx, 1.7, wz, 4.2, 0.35, 0.66, cream);
      if (wallIdx % 2 === 0) {
        this.addBox(wx - 1.1, 2.2, wz, 0.9, 0.8, 0.7, brick);
        this.addBox(wx + 1.1, 2.2, wz, 0.9, 0.8, 0.7, brick);
      }
      placed++;
      if (wallIdx++ > (this.lowQuality ? 30 : 60)) break;
    }
    const sc = 4.0;
    const moatR = 58 * sc;
    const mSegs = 26;
    for (let k = 0; k < mSegs; k++) {
      const a0 = (k / mSegs) * TAU, a1 = ((k + 1) / mSegs) * TAU;
      this.addTri([0, -0.32, 0], [Math.cos(a0) * moatR, -0.32, Math.sin(a0) * moatR], [Math.cos(a1) * moatR, -0.32, Math.sin(a1) * moatR], water);
    }
    this.addBox(0, 1.1 * sc, 0, 80 * sc, 2.2 * sc, 80 * sc, stoneDark);
    const wallR = 47 * sc;
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * TAU;
      const wx = Math.cos(a) * wallR;
      const wz = Math.sin(a) * wallR;
      this.addBox(wx, 2.0 * sc, wz, 5.6 * sc, 4.0 * sc, 0.8 * sc, stoneDark);
      this.addBox(wx - 1.6 * sc, 4.6 * sc, wz, 1.2 * sc, 1.2 * sc, 0.9 * sc, stone);
      this.addBox(wx + 1.6 * sc, 4.6 * sc, wz, 1.2 * sc, 1.2 * sc, 0.9 * sc, stone);
    }
    this.addBox(0, 17 * sc, 0, 44 * sc, 34 * sc, 26 * sc, stone);
    for (let bz = -12 * sc; bz <= 12 * sc; bz += 4 * sc) {
      this.addBox(-20 * sc, 35 * sc, bz, 1.6 * sc, 1.8 * sc, 1.4 * sc, stoneDark);
      this.addBox(20 * sc, 35 * sc, bz, 1.6 * sc, 1.8 * sc, 1.4 * sc, stoneDark);
    }
    this.addBox(-20 * sc, 33.5 * sc, 0, 1.2 * sc, 0.8 * sc, 28 * sc, cream);
    this.addBox(20 * sc, 33.5 * sc, 0, 1.2 * sc, 0.8 * sc, 28 * sc, cream);
    for (const sx of [-1, 1]) {
      const tx = sx * 21 * sc;
      this.addCylinder(tx, 0, 0, 7.2 * sc, 52 * sc, 12, stone);
      this.addCylinder(tx, 0, 0, 7.9 * sc, 1.4 * sc, 12, cream);
      this.addCone(tx, 52 * sc, 0, 7.9 * sc, 15 * sc, 12, roofRed);
      this.addCone(tx, 67 * sc, 0, 0.9 * sc, 6 * sc, 8, [0.35, 0.25, 0.14]);
      this.addSphere(tx, 73.2 * sc, 0, 1.0 * sc, 7, gold);
    }
    this.addCylinder(0, 0, 0, 9.4 * sc, 72 * sc, 14, stoneDark);
    this.addCone(0, 72 * sc, 0, 9.9 * sc, 20 * sc, 14, roofRed);
    this.addCone(0, 92 * sc, 0, 1.1 * sc, 9 * sc, 8, [0.35, 0.25, 0.14]);
    this.addSphere(0, 101.5 * sc, 0, 1.4 * sc, 8, gold);
    this.addBox(3.2 * sc, 98 * sc, 0, 6.4 * sc, 2.2 * sc, 0.3 * sc, [0.95, 0.95, 0.97]);
    this.addBox(6.2 * sc, 98 * sc, 0, 0.3 * sc, 2.2 * sc, 0.3 * sc, [0.9, 0.9, 0.93]);
    this.addBox(22.4 * sc, 9 * sc, 0, 0.8 * sc, 18 * sc, 10 * sc, [0.1, 0.08, 0.07]);
    this.addBox(22.4 * sc, 19.5 * sc, 0, 0.8 * sc, 2.6 * sc, 11 * sc, cream);
    this.addSphere(22.9 * sc, 27 * sc, 0, 1.8 * sc, 9, gold);
    this.addSphere(22.9 * sc, 28.8 * sc, 0, 0.7 * sc, 7, [1.0, 0.95, 0.6]);
    for (let k = 0; k < 4; k++) {
      this.addBox((23.5 + k * 2.1) * sc, (1.0 - k * 0.35) * sc, 0, 2.2 * sc, 0.5 * sc, 6.5 * sc, wood);
    }
    this.addBox(34 * sc, 0.7 * sc, 0, 7 * sc, 0.7 * sc, 6 * sc, wood);
    for (const wz of [-7 * sc, -2.5 * sc, 2.5 * sc, 7 * sc]) {
      this.addBox(19.6 * sc, 24 * sc, wz, 0.4 * sc, 4.5 * sc, 2.2 * sc, [0.12, 0.1, 0.14]);
      this.addBox(-19.6 * sc, 24 * sc, wz, 0.4 * sc, 4.5 * sc, 2.2 * sc, [0.12, 0.1, 0.14]);
    }
    for (const sx of [-1, 1]) {
      const tx = sx * 21 * sc;
      for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
        this.addBox(tx + Math.cos(ang) * 7.4 * sc, 20 * sc, Math.sin(ang) * 7.4 * sc, 0.9 * sc, 5 * sc, 1.6 * sc, [0.12, 0.1, 0.14]);
      }
    }
    let treeIdx = 0;
    for (let i = 0; i < pts.length; i += (this.lowQuality ? 12 : 6)) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      for (const side of [-1, 1]) {
        if (Math.random() < 0.4) continue;
        const dist = p.width / 2 + 26 + Math.random() * 24;
        const tx = p.x + ppx * dist * side + (Math.random() - 0.5) * 8;
        const tz = p.z + ppz * dist * side + (Math.random() - 0.5) * 8;
        this.addMarioTree(tx, tz, 1.2 + Math.random() * 0.9);
        placed++;
        if (treeIdx++ > (this.lowQuality ? 26 : 54)) break;
      }
      if (treeIdx > (this.lowQuality ? 26 : 54)) break;
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU + 0.1;
      const r = 250 + (k % 3) * 14;
      this.addMarioTree(Math.cos(a) * r, Math.sin(a) * r, 1.6 + (k % 2) * 0.6);
      placed++;
    }
    for (let k = 0; k < 30; k++) {
      const a = Math.random() * TAU;
      const r = 192 + Math.random() * 56;
      const bx = Math.cos(a) * r + (Math.random() - 0.5) * 14;
      const bz = Math.sin(a) * r + (Math.random() - 0.5) * 14;
      if (Math.hypot(bx, bz) < 192) continue;
      this.addSphere(bx, 0.7, bz, 0.9 + Math.random() * 0.7, 7, [0.16, 0.6, 0.24]);
      placed++;
    }
    let blockIdx = 0;
    for (let i = 0; i < pts.length; i += (this.lowQuality ? 22 : 11)) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      const side = (i / 11) % 2 === 0 ? -1 : 1;
      const dist = p.width / 2 + 4 + Math.random() * 3;
      const bx = p.x + ppx * dist * side;
      const bz = p.z + ppz * dist * side;
      this.addBox(bx, 1.4, bz, 2.6, 2.6, 2.6, gold);
      this.addBox(bx, 1.4, bz, 2.9, 0.5, 2.9, [0.7, 0.55, 0.12]);
      placed++;
      if (blockIdx++ > (this.lowQuality ? 5 : 12)) break;
    }
    const caveCount = this.lowQuality ? 2 : 4;
    for (let k = 0; k < caveCount; k++) {
      const frac = (k + 0.5) / caveCount;
      const ci = Math.floor(frac * pts.length) % pts.length;
      if (ci < pts.length * 0.08 || ci > pts.length * 0.92) continue;
      const p = pts[ci];
      this.addCaveTunnel(p.x, p.z, p.dirX, p.dirZ, p.width / 2);
      placed++;
    }
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * TAU + Math.random() * 0.5;
      const r = 470 + Math.random() * 90;
      const hx = Math.cos(a) * r;
      const hz = Math.sin(a) * r;
      const hs = 26 + Math.random() * 22;
      this.addEllipsoid(hx, hs * 0.35, hz, hs * 0.9, hs * 0.7, hs * 0.9, 10, [0.2, 0.5, 0.2]);
      this.addEllipsoid(hx, hs * 0.3, hz, hs * 0.8, hs * 0.55, hs * 0.8, 8, [0.3, 0.6, 0.26]);
      placed++;
    }
    return placed;
  }

  /** Synthwave neon theme: grid plain, towers, palms, sign pylons and parked
   *  retro cars. Replaces the old addNeonScenery raw-vertex builder. */
  private buildNeonScenery(): number {
    const pts = this.points;
    if (pts.length === 0) return 0;
    let placed = 0;
    this.addQuad([-900, -0.4, -900], [900, -0.4, -900], [900, -0.4, 900], [-900, -0.4, 900], [0.05, 0.015, 0.11]);
    const gridCol = [0.32, 0.04, 0.46];
    for (let k = 0; k < 26; k++) {
      const ang = (k / 26) * Math.PI * 2 + 0.21;
      const dx = Math.cos(ang), dz = Math.sin(ang);
      const npx = -dz, npz = dx, w = 0.18;
      for (let r = 1; r <= 5; r++) {
        const near = 58 + r * 56, far = near + 132;
        this.addQuad(
          [dx * near - npx * w, -0.24, dz * near - npz * w],
          [dx * far - npx * w, -0.24, dz * far - npz * w],
          [dx * far + npx * w, -0.24, dz * far + npz * w],
          [dx * near + npx * w, -0.24, dz * near + npz * w],
          gridCol,
        );
        placed++;
      }
    }
    for (let r = 1; r <= 4; r++) {
      const radius = 92 + r * 82, segs = 56;
      let lx = Math.cos(0) * radius, lz = Math.sin(0) * radius;
      for (let s = 1; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const cx = Math.cos(a) * radius, cz = Math.sin(a) * radius;
        const npx = -lz / radius, npz = lx / radius, w = 0.18;
        this.addQuad(
          [lx - npx * w, -0.24, lz - npz * w],
          [cx - npx * w, -0.24, cz - npz * w],
          [cx + npx * w, -0.24, cz + npz * w],
          [lx + npx * w, -0.24, lz + npz * w],
          gridCol,
        );
        lx = cx; lz = cz;
        placed++;
      }
    }
    const palette = [[0.05, 0.02, 0.11], [0.04, 0.06, 0.13], [0.08, 0.02, 0.12], [0.06, 0.04, 0.15], [0.03, 0.08, 0.11]];
    const winColors = [[0.3, 1.0, 1.0], [1.0, 0.3, 0.9], [0.45, 0.4, 1.0], [1.0, 0.55, 0.25]];
    let bIdx = 0;
    for (let i = 0; i < pts.length; i += 4) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      for (const side of [-1, 1]) {
        const dist = p.width / 2 + 46 + Math.random() * 30;
        const bx = p.x + ppx * dist * side + (Math.random() - 0.5) * 8;
        const bz = p.z + ppz * dist * side + (Math.random() - 0.5) * 8;
        const h = 16 + Math.random() * 46, w = 4 + Math.random() * 4, d = 4 + Math.random() * 4;
        const col = palette[Math.floor(Math.random() * palette.length)];
        const win = winColors[Math.floor(Math.random() * winColors.length)];
        this.addBox(bx, h / 2, bz, w, h, d, col);
        const rows = Math.max(4, Math.floor(h / 3.2));
        for (const sx of [-1, 1]) {
          const zc = bz + sx * (d / 2 + 0.05);
          for (let r = 0; r < rows; r++) {
            const wy = 1.2 + r * (h - 2.4) / rows;
            this.addWindowQuad(bx - w * 0.26, wy, zc, 1.1, 1.1, 0, sx, win);
            this.addWindowQuad(bx + w * 0.26, wy, zc, 1.1, 1.1, 0, sx, win);
          }
        }
        for (const sz of [-1, 1]) {
          const xc = bx + sz * (w / 2 + 0.05);
          for (let r = 0; r < rows; r++) {
            const wy = 1.2 + r * (h - 2.4) / rows;
            this.addWindowQuad(xc, wy, bz - d * 0.26, 1.1, 1.1, sz, 0, win);
            this.addWindowQuad(xc, wy, bz + d * 0.26, 1.1, 1.1, sz, 0, win);
          }
        }
        this.addBox(bx, h + 0.5, bz, w * 0.7, 1.0, d * 0.7, [0.04, 0.04, 0.07]);
        this.addBox(bx, h + 1.1, bz, w * 0.5, 0.24, d * 0.5, win);
        placed++;
        if (bIdx++ > 26) break;
      }
      if (bIdx > 26) break;
    }
    let palmIdx = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      for (const side of [-1, 1]) {
        if (Math.random() < 0.3) continue;
        const dist = p.width / 2 + 18 + Math.random() * 12;
        const px = p.x + ppx * dist * side, pz = p.z + ppz * dist * side;
        this.addNeonPalm(px, pz, 0.9 + Math.random() * 0.5);
        placed++;
        if (palmIdx++ > 26) break;
      }
      if (palmIdx > 26) break;
    }
    const signCols = [[0.3, 1, 1], [1, 0.3, 0.9], [1, 0.55, 0.25], [0.45, 0.4, 1]];
    const carCols = [[0.9, 0.15, 0.6], [0.2, 0.9, 1], [1, 0.6, 0.1], [0.4, 0.3, 1]];
    let neonPropIdx = 0;
    for (let i = 0; i < pts.length; i += (this.lowQuality ? 14 : 7)) {
      const p = pts[i];
      const ppx = -p.dirZ, ppz = p.dirX;
      const side = (i / 7) % 2 === 0 ? -1 : 1;
      const dist = p.width / 2 + 7 + Math.random() * 5;
      const px = p.x + ppx * dist * side + (Math.random() - 0.5) * 3;
      const pz = p.z + ppz * dist * side + (Math.random() - 0.5) * 3;
      if (Math.random() < 0.5) {
        this.addNeonSignPylon(px, pz, p.dirX, p.dirZ, signCols[Math.floor(Math.random() * signCols.length)]);
      } else {
        this.addRetroCar(px, pz, p.dirX, p.dirZ, carCols[Math.floor(Math.random() * carCols.length)]);
      }
      placed++;
      if (neonPropIdx++ > (this.lowQuality ? 18 : 44)) break;
    }
    return placed;
  }

  private addNeonPalm(px: number, pz: number, s: number): void {
    const trunk = [0.02, 0.015, 0.05];
    const frond = [0.03, 0.02, 0.06];
    const accents = [[0.3, 1.0, 1.0], [1.0, 0.3, 0.9]];
    const th = (4.2 + Math.random() * 1.8) * s;
    const lean = (Math.random() - 0.5) * 0.5;
    this.addCylinder(px, 0, pz, 0.16 * s, th, 5, trunk);
    const topX = px + lean, topZ = pz;
    const acc = accents[Math.floor(Math.random() * accents.length)];
    const nFronds = 5 + Math.floor(Math.random() * 3);
    for (let f = 0; f < nFronds; f++) {
      const a = (f / nFronds) * Math.PI * 2 + Math.random() * 0.4;
      const len = (2.6 + Math.random() * 1.4) * s;
      const ex = topX + Math.cos(a) * len, ez = topZ + Math.sin(a) * len;
      const ey = th + 0.6 + Math.random() * 1.2;
      this.addStrut(topX, th + 0.2, topZ, ex, ey, ez, 0.13 * s, frond);
      if (f === 0) this.addStrut(topX, th + 0.2, topZ, ex, ey, ez, 0.05 * s, acc);
    }
    this.addSphere(topX, th + 0.4, topZ, 0.3 * s, 6, [0.04, 0.03, 0.07]);
  }

  private addNeonSignPylon(x: number, z: number, dirX: number, dirZ: number, col: number[]): void {
    const dark = [0.05, 0.04, 0.09];
    const ppx = -dirZ, ppz = dirX;
    this.addCylinder(x, 0, z, 0.07, 2.6, 5, dark);
    this.addOrientedBox(x, 3.0, z, 2.0, 1.0, 0.16, ppx, ppz, dark);
    this.addOrientedBox(x, 3.0, z, 1.8, 0.5, 0.2, ppx, ppz, col);
    this.addOrientedBox(x, 3.55, z, 0.8, 0.3, 0.18, ppx, ppz, col);
  }

  private addRetroCar(x: number, z: number, dirX: number, dirZ: number, col: number[]): void {
    const dark = [0.12, 0.1, 0.2];
    const glass = [0.3, 0.9, 1];
    const ppx = -dirZ, ppz = dirX;
    this.addOrientedBox(x, 0.32, z, 2.0, 0.4, 0.95, dirX, dirZ, col);
    this.addOrientedBox(x + dirX * 0.2, 0.62, z + dirZ * 0.2, 1.0, 0.35, 0.8, dirX, dirZ, glass);
    this.addOrientedBox(x - dirX * 0.3, 0.55, z - dirZ * 0.3, 0.6, 0.3, 0.8, dirX, dirZ, dark);
    for (const [ox, oz] of [[0.6, 0.42], [0.6, -0.42], [-0.6, 0.42], [-0.6, -0.42]]) {
      this.addCylinder(x + dirX * ox + ppx * oz, 0.14, z + dirZ * ox + ppz * oz, 0.2, 0.28, 6, [0.08, 0.08, 0.1]);
    }
  }

  /** Default forest theme: trees, floor mushrooms and fallen logs. Replaces
   *  the old addForestScenery raw-vertex builder. */
  private buildForestScenery(): number {
    const pts = this.points;
    if (pts.length === 0) return 0;
    const trunk = [0.3, 0.15, 0.05];
    const greenLight = [0.1, 0.35, 0.06];
    const greenMid = [0.05, 0.28, 0.04];
    const greenDark = [0.03, 0.2, 0.03];
    let placed = 0;
    let treeIdx = 0;
    const treeCap = this.lowQuality ? 64 : 96;
    for (let i = 0; i < pts.length; i += 4) {
      const p = pts[i];
      const ppx = -p.dirZ;
      const ppz = p.dirX;
      const dist = p.width / 2 + 22 + Math.random() * 22;
      for (const side of [-1, 1]) {
        const tx = p.x + ppx * dist * side + (Math.random() - 0.5) * 10;
        const tz = p.z + ppz * dist * side + (Math.random() - 0.5) * 10;
        const roll = Math.random();
        if (roll < 0.35) {
          const th = 2.0 + Math.random() * 2.5;
          this.addCylinder(tx, 0, tz, 0.12, th, 6, trunk);
          const cr = 0.7 + Math.random() * 0.8;
          const ch = 1.5 + Math.random() * 1.2;
          this.addCone(tx, th - 0.2, tz, cr, ch, 10, greenMid);
          this.addCone(tx, th - 0.2 + ch * 0.4, tz, cr * 0.65, ch * 0.6, 10, greenDark);
          this.addCone(tx, th - 0.2 + ch * 0.8, tz, cr * 0.25, ch * 0.25, 8, greenLight);
        } else if (roll < 0.65) {
          const th = 0.6 + Math.random() * 0.5;
          this.addCylinder(tx, 0, tz, 0.1, th, 5, trunk);
          const sr = 0.5 + Math.random() * 0.6;
          this.addSphere(tx, th + sr * 0.7, tz, sr, 10, greenLight);
          this.addSphere(tx, th + sr * 0.5, tz, sr * 0.7, 8, greenMid);
        } else {
          const th = 0.8 + Math.random() * 0.5;
          this.addCylinder(tx, 0, tz, 0.1, th, 5, trunk);
          const bottleDefs = [
            { r: 0.5 + Math.random() * 0.3, h: 0.6 + Math.random() * 0.3, c: greenDark },
            { r: 0.8 + Math.random() * 0.4, h: 0.7 + Math.random() * 0.3, c: greenMid },
            { r: 0.6 + Math.random() * 0.3, h: 0.5 + Math.random() * 0.2, c: greenLight },
          ];
          let y = th - 0.2;
          for (const def of bottleDefs) {
            this.addCone(tx, y, tz, def.r, def.h, 10, def.c);
            y += def.h * 0.6;
          }
        }
        if (Math.random() < 0.4) {
          const sx = tx + (Math.random() - 0.5) * 1.5;
          const sz = tz + (Math.random() - 0.5) * 1.5;
          this.addSphere(sx, 0.2, sz, 0.2 + Math.random() * 0.15, 6, greenDark);
        }
        placed++;
        if (treeIdx++ > treeCap) break;
      }
      if (treeIdx > treeCap) break;
    }
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 120 + Math.random() * 100;
      const dx = pts[0].x + Math.cos(a) * dist;
      const dz = pts[0].z + Math.sin(a) * dist;
      this.addCone(dx, 0, dz, 0.6 + Math.random() * 0.5, 1.0 + Math.random() * 0.8, 6, greenDark);
      placed++;
    }
    let floorIdx = 0;
    for (let i = 0; i < pts.length; i += (this.lowQuality ? 12 : 6)) {
      const p = pts[i];
      const ppx = -p.dirZ;
      const ppz = p.dirX;
      for (const side of [-1, 1]) {
        const dist = p.width / 2 + 12 + Math.random() * 10;
        const fx = p.x + ppx * dist * side + (Math.random() - 0.5) * 5;
        const fz = p.z + ppz * dist * side + (Math.random() - 0.5) * 5;
        const roll = Math.random();
        if (roll < 0.3) {
          const n = 2 + Math.floor(Math.random() * 2);
          for (let m = 0; m < n; m++) {
            const mx = fx + (Math.random() - 0.5) * 0.6;
            const mz = fz + (Math.random() - 0.5) * 0.6;
            this.addCylinder(mx, 0.08, mz, 0.035, 0.16, 4, [0.9, 0.9, 0.92]);
            this.addCone(mx, 0.18, mz, 0.13, 0.12, 6, Math.random() < 0.5 ? [0.85, 0.2, 0.18] : [0.9, 0.55, 0.2]);
            placed++;
          }
        } else if (roll < 0.6) {
          this.addCylinder(fx, 0.22, fz, 0.16, 0.4, 6, [0.45, 0.28, 0.14]);
          placed++;
        }
        if (floorIdx++ > (this.lowQuality ? 40 : 90)) break;
      }
      if (floorIdx > (this.lowQuality ? 40 : 90)) break;
    }
    return placed;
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
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    for (const material of materials) material.dispose();
    for (const material of this.meshMaterials.values()) material.dispose();
    for (const material of this.roadMaterials) material.dispose();
    this.meshMaterials.clear();
    this.roadMaterials = [];
    this.built = false;
  }
}
