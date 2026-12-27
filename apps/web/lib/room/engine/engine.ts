import {
  AmbientLight,
  Color,
  DirectionalLight,
  Group,
  MathUtils,
  MeshDistanceMaterial,
  Matrix4,
  Mesh,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Plane,
  PointLight,
  Raycaster,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  LinearMipmapLinearFilter,
  type Material,
  type Texture,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildModel } from '../models';
import type { GiBox, Model } from '../kit';
import type { Mood, RoomDoc, RoomItem, Wall } from '../types';
import { WALL_T } from '../types';
import { MOODS, undevelop, type MoodSpec } from '../moods';
import { dependants, halfExtents, keepInside, onWall, wallLength, WALL_ROT } from '../layout';
import { roomUniforms } from './uniforms';
import { surfaceMaterial } from './material';
import { BounceVolume } from './gi';
import { Refiner } from './refine';
import { Post } from './post';
import { buildFloor, buildWall, floorFinish, wallFinish } from './shell';
import { AVG_MIX } from '../textures';
import { MAX_LAMPS, MAX_WINDOWS } from './glsl';

export type Quality = 'high' | 'medium' | 'low';
export type View = 'corner' | 'plan' | 'front';

export interface EngineEvents {
  onSelect?: (id: string | null) => void;
  /** Live, while a piece is being dragged. */
  onDrag?: (item: RoomItem) => void;
  /** Once, when the drag ends. */
  onDrop?: (item: RoomItem) => void;
  onHover?: (id: string | null) => void;
  /** After every drawn frame, so labels can follow the picture. */
  onFrame?: () => void;
  /** 0 while moving, rising to 1 as the picture finishes refining. */
  onRefine?: (progress: number) => void;
}

interface Entry {
  item: RoomItem;
  key: string;
  group: Group;
  model: Model;
  mesh: Mesh;
}

const WALLS: Wall[] = ['n', 'e', 's', 'w'];
const OUTWARD: Record<Wall, [number, number]> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const REFINE_SAMPLES = 360;

export function pickQuality(): Quality {
  if (typeof navigator === 'undefined') return 'medium';
  const coarse = matchMedia('(pointer: coarse)').matches;
  const cores = navigator.hardwareConcurrency || 4;
  if (coarse) return cores >= 8 ? 'medium' : 'low';
  return cores >= 8 ? 'high' : 'medium';
}

export class RoomEngine {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(24, 1, 0.5, 80);
  readonly controls: OrbitControls;
  private scene = new Scene();
  private uniforms = roomUniforms();
  private bounce: BounceVolume;
  private refiner: Refiner | null = null;
  private post: Post;
  private base: Material;
  private pane: Material;
  private lampShadow = lampShadowMaterial();
  private pictures = new Map<string, Material>();
  private loader = new TextureLoader();
  private entries = new Map<string, Entry>();
  private walls = {} as Record<Wall, Group>;
  private floor = new Group();
  private ground: Mesh;
  private sun = new DirectionalLight('#fff', 1);
  private key = new DirectionalLight('#fff', 1);
  private lamps: PointLight[] = [];
  private doc: RoomDoc | null = null;
  private shellKey = '';
  private mood: MoodSpec = MOODS.golden;
  private moodName: Mood | null = null;
  private frame = 0;
  private alive = true;
  private dirtyUntil = 0;
  private stillSince = 0;
  private bvhDirty = true;
  private shadowsDirty = true;
  private mix = 0;
  private selected: string | null = null;
  private drag: { id: string; offset: Vector3; moved: boolean; pointer: number } | null = null;
  private press: { x: number; y: number; id: string | null } | null = null;
  private ray = new Raycaster();
  private size = new Vector2(1, 1);
  private ro: ResizeObserver;
  private fly: {
    from: Vector3;
    to: Vector3;
    t0: Vector3;
    t1: Vector3;
    start: number;
    time: number;
  } | null = null;
  private visible = true;
  private lastView = new Matrix4();
  private pending = 0;
  private capturing = false;
  private refineAllowed = true;

  constructor(
    private canvas: HTMLCanvasElement,
    private options: {
      quality?: Quality;
      interactive?: boolean;
      events?: EngineEvents;
      maxPixelRatio?: number;
    } = {},
  ) {
    const quality = options.quality ?? pickQuality();
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    const gl = this.renderer.getContext();
    if (
      !gl.getExtension('EXT_color_buffer_float') &&
      !gl.getExtension('EXT_color_buffer_half_float')
    )
      throw new Error('This browser cannot draw the room.');
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    const cap =
      options.maxPixelRatio ?? (quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1.25);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));

    this.bounce = new BounceVolume(
      this.uniforms,
      quality === 'high' ? 48 : quality === 'medium' ? 32 : 20,
    );
    this.post = new Post(this.uniforms, {
      samples: quality === 'low' ? 2 : 4,
      ao: quality !== 'low',
    });
    this.refineAllowed = quality !== 'low' && !!gl.getExtension('EXT_color_buffer_float');
    if (this.refineAllowed) this.refiner = new Refiner(this.uniforms);
    this.base = surfaceMaterial(this.uniforms, 'room');
    this.pane = surfaceMaterial(this.uniforms, 'pane');

    this.ground = new Mesh(new PlaneGeometry(120, 120), surfaceMaterial(this.uniforms, 'ground'));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.222;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground, this.floor, new AmbientLight('#000', 0));
    for (const w of WALLS) {
      this.walls[w] = new Group();
      this.scene.add(this.walls[w]);
    }
    for (const [light, size, radius] of [
      [this.sun, quality === 'high' ? 2048 : 1024, 2.2],
      [this.key, quality === 'low' ? 1024 : 2048, 9],
    ] as const) {
      light.castShadow = true;
      light.shadow.mapSize.set(size, size);
      light.shadow.radius = radius;
      light.shadow.bias = -0.0006;
      light.shadow.normalBias = 0.018;
      this.scene.add(light, light.target);
    }
    for (let i = 0; i < MAX_LAMPS; i++) {
      const l = new PointLight('#fff', 0, 0, 2);
      l.position.set(0, -50, 0);
      if (i < 3 && quality !== 'low') {
        l.castShadow = true;
        l.shadow.mapSize.set(512, 512);
        l.shadow.radius = 3.5;
        l.shadow.bias = -0.004;
        l.shadow.normalBias = 0.02;
        l.shadow.camera.near = 0.06;
        l.shadow.camera.far = 12;
      }
      this.lamps.push(l);
      this.scene.add(l);
    }

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minPolarAngle = 0.02;
    this.controls.maxPolarAngle = 1.5;
    this.controls.enabled = options.interactive !== false;
    this.controls.enablePan = false;
    if (options.interactive === false) canvas.style.touchAction = 'auto';
    this.controls.addEventListener('start', () => (this.fly = null));

    if (options.interactive !== false) {
      canvas.addEventListener('pointerdown', this.onDown, { capture: true });
      canvas.addEventListener('pointermove', this.onMove);
      canvas.addEventListener('pointerup', this.onUp);
      canvas.addEventListener('pointercancel', this.onUp);
    }
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement ?? canvas);
    document.addEventListener('visibilitychange', this.wake);
    this.resize();
    void this.refiner?.compile(this.renderer).catch(() => (this.refineAllowed = false));
    this.loop();
  }

  /* ───────────── room ───────────── */

  /** Shows a room. Only what changed is rebuilt. */
  setRoom(doc: RoomDoc) {
    const first = !this.doc;
    const resized =
      first || this.doc!.w !== doc.w || this.doc!.d !== doc.d || this.doc!.h !== doc.h;
    this.doc = doc;
    const shellKey = JSON.stringify([doc.w, doc.d, doc.h, doc.style, doc.openings]);
    if (shellKey !== this.shellKey) {
      this.shellKey = shellKey;
      this.buildShell(doc);
      if (resized) {
        this.uniforms.uRoom.value.set(doc.w, doc.h, doc.d);
        this.bounce.resize(doc.w, doc.h, doc.d);
        this.frameRoom(first);
      }
      this.touch(true);
    }
    if (doc.mood !== this.moodName) this.setMood(doc.mood);
    this.syncItems(doc.items);
  }

  private clear(group: Group) {
    for (const child of [...group.children]) {
      group.remove(child);
      if (child instanceof Mesh) child.geometry.dispose();
    }
  }

  private buildShell(doc: RoomDoc) {
    this.clear(this.floor);
    this.floor.add(this.meshOf(buildFloor(doc)));
    for (const w of WALLS) {
      const g = this.walls[w];
      this.clear(g);
      const model = buildWall(doc, w);
      const mesh = this.meshOf(model);
      mesh.userData.boxes = model.boxes;
      g.add(mesh);
      for (const o of doc.openings.filter((x) => x.wall === w)) {
        const pane = new Mesh(new PlaneGeometry(o.w, o.h), this.pane);
        const flip = w === 'w' || w === 's' ? -1 : 1;
        pane.position.set(o.u * flip, o.sill + o.h / 2, -WALL_T * 0.94);
        pane.userData.pane = true;
        g.add(pane);
      }
      const at = onWall(doc, w, 0);
      g.position.set(at.x, 0, at.z);
      g.rotation.y = WALL_ROT[w];
      g.updateMatrixWorld(true);
    }
    const u = this.uniforms;
    const wins = doc.openings.slice(0, MAX_WINDOWS);
    u.uWinCount.value = wins.length;
    wins.forEach((o, i) => {
      u.uWin.value[i]!.set(o.u, o.sill, o.w / 2, o.h);
      u.uWinInfo.value[i]!.set(WALLS.indexOf(o.wall), o.arch ? 1 : 0, 0, 0);
    });
    const avg = (f: { color: string; color2?: string; layer?: keyof typeof AVG_MIX }) =>
      new Color(f.color).lerp(new Color(f.color2 ?? f.color), AVG_MIX[f.layer ?? 'plain']);
    this.bounce.setShell(
      avg(floorFinish(doc)),
      WALLS.map((w) => avg(wallFinish(doc, w))),
    );
    // Fit the sun and studio-light shadows around the room.
    const r = Math.hypot(doc.w, doc.d, doc.h) / 2 + 0.6;
    for (const light of [this.sun, this.key]) {
      const c = light.shadow.camera;
      c.left = c.bottom = -r;
      c.right = c.top = r;
      c.near = 0.1;
      c.far = r * 4;
      c.updateProjectionMatrix();
    }
  }

  private meshOf(model: Model) {
    const mesh = new Mesh(model.geometry, this.base);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDistanceMaterial = this.lampShadow;
    return mesh;
  }

  private pictureMaterial(url: string, rough: number, glow: number, cut: boolean) {
    const key = [url, rough, glow, cut].join('|');
    let m = this.pictures.get(key);
    if (!m) {
      const tex: Texture = this.loader.load(url, () => this.touch());
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 8;
      tex.minFilter = LinearMipmapLinearFilter;
      m = surfaceMaterial(this.uniforms, 'picture', tex, { rough, glow, cut });
      this.pictures.set(key, m);
    }
    return m;
  }

  private syncItems(items: RoomItem[]) {
    const seen = new Set<string>();
    let changed = false;
    for (const item of items) {
      seen.add(item.id);
      const image = this.imageFor?.(item);
      const key = [
        item.kind,
        ...item.size,
        item.colors.join(),
        item.on !== false,
        image ?? '',
      ].join('|');
      const old = this.entries.get(item.id);
      if (old && old.key === key) {
        const p = old.item;
        if (
          p.x !== item.x ||
          p.y !== item.y ||
          p.z !== item.z ||
          p.rot !== item.rot ||
          p.wall !== item.wall
        ) {
          old.item = item;
          this.place(old);
          changed = true;
        } else old.item = item;
        continue;
      }
      if (old) this.scene.remove(old.group);
      const model = buildModel(item.kind, {
        w: item.size[0],
        h: item.size[1],
        d: item.size[2],
        colors: item.colors,
        on: item.on !== false,
        image,
        seed: item.id,
      });
      const group = new Group();
      const mesh = this.meshOf(model);
      mesh.userData.id = item.id;
      group.add(mesh);
      for (const p of model.pictures) {
        const pic = new Mesh(
          new PlaneGeometry(p.w, p.h),
          this.pictureMaterial(p.url, p.rough, p.glow, p.cut),
        );
        pic.applyMatrix4(p.matrix);
        pic.userData.id = item.id;
        pic.castShadow = p.cut;
        pic.receiveShadow = true;
        group.add(pic);
      }
      const entry: Entry = { item, key, group, model, mesh };
      this.entries.set(item.id, entry);
      this.scene.add(group);
      this.place(entry);
      changed = true;
    }
    for (const [id, e] of this.entries)
      if (!seen.has(id)) {
        this.scene.remove(e.group);
        this.entries.delete(id);
        changed = true;
      }
    if (this.selected && !this.entries.has(this.selected)) this.select(null);
    if (changed) {
      this.syncLamps();
      this.touch();
    }
  }
  /** Lets the app say which photo a product should show. */
  imageFor?: (item: RoomItem) => string | undefined;

  private place(e: Entry) {
    e.group.position.set(e.item.x, e.item.y, e.item.z);
    e.group.rotation.y = e.item.rot;
    e.group.updateMatrixWorld(true);
  }

  private syncLamps() {
    const found: { at: Vector3; color: Color; power: number; radius: number; shadow: boolean }[] =
      [];
    for (const e of this.entries.values())
      for (const l of e.model.lamps)
        found.push({
          at: l.at.clone().applyMatrix4(e.group.matrixWorld),
          color: new Color(l.color),
          power: l.power * this.mood.lamps,
          radius: l.radius,
          shadow: l.shadow,
        });
    found.sort((a, b) => Number(b.shadow) - Number(a.shadow) || b.power - a.power);
    for (let i = 0; i < MAX_LAMPS; i++) {
      const f = found[i];
      const light = this.lamps[i]!;
      const c = this.uniforms.uLampCol.value[i]!;
      if (f) {
        light.position.copy(f.at);
        light.color.copy(f.color);
        light.intensity = f.power;
        this.uniforms.uLampPos.value[i]!.set(f.at.x, f.at.y, f.at.z, f.radius);
        c.copy(f.color).multiplyScalar(f.power);
      } else {
        light.intensity = 0;
        light.position.set(0, -50, 0);
        this.uniforms.uLampPos.value[i]!.set(0, -50, 0, 0.05);
        c.setRGB(0, 0, 0);
      }
    }
  }

  setMood(name: Mood) {
    this.moodName = name;
    const m = (this.mood = MOODS[name]);
    const u = this.uniforms;
    u.uSunDir.value.set(...m.sun).normalize();
    u.uKeyDir.value.set(...m.key).normalize();
    u.uSunCol.value.set(m.sunColor).multiplyScalar(m.sunPower);
    u.uKeyCol.value.set(m.keyColor).multiplyScalar(m.keyPower);
    u.uSky.value.set(m.sky).multiplyScalar(m.skyPower);
    u.uFillTop.value.set(m.fillTop).multiplyScalar(m.fillPower);
    u.uFillSide.value.set(m.fillSide).multiplyScalar(m.fillPower);
    u.uFillLow.value.set(m.fillLow).multiplyScalar(m.fillPower);
    u.uHaze.value = m.haze;
    // The backdrop is given as the colour you should end up seeing.
    u.uBgIn.value.setRGB(...undevelop(m.bgIn, m));
    u.uBgOut.value.setRGB(...undevelop(m.bgOut, m));
    const keyUp = Math.max(0, u.uKeyDir.value.y);
    // What an open patch of ground receives, so shadows can be drawn relative to it.
    u.uGroundRef.value
      .copy(u.uFillSide.value)
      .lerp(u.uFillTop.value, 0.6667)
      .add(
        new Color(u.uKeyCol.value.r, u.uKeyCol.value.g, u.uKeyCol.value.b).multiplyScalar(
          keyUp / Math.PI,
        ),
      );
    this.sun.color.set(m.sunColor);
    this.sun.intensity = m.sunPower;
    this.sun.position.copy(u.uSunDir.value).multiplyScalar(9);
    this.key.color.set(m.keyColor);
    this.key.intensity = m.keyPower;
    this.key.position.copy(u.uKeyDir.value).multiplyScalar(9);
    this.post.exposure.value = m.exposure;
    this.post.grade.value.set(...m.grade);
    this.syncLamps();
    this.touch(true);
  }

  /* ───────────── camera ───────────── */

  private inset = { top: 0, bottom: 0 };
  /** Space covered by controls, in CSS pixels, that the room should stay clear of. */
  setInset(top: number, bottom: number) {
    if (this.inset.top === top && this.inset.bottom === bottom) return;
    this.inset = { top, bottom };
    if (this.doc) this.frameRoom(true);
  }
  private viewpoint(view: View) {
    const doc = this.doc!;
    const target = new Vector3(0, view === 'plan' ? 0 : doc.h * 0.36, 0);
    const dir =
      view === 'plan'
        ? new Vector3(0.0001, 1, 0.02)
        : view === 'front'
          ? new Vector3(0.12, 0.3, 1)
          : new Vector3(1, 0.86, 1.06);
    dir.normalize();
    // Step back until every corner of the room is in frame.
    const cam = new PerspectiveCamera(this.camera.fov, this.camera.aspect, 0.1, 100);
    const corners: Vector3[] = [];
    for (const x of [-1, 1])
      for (const y of [0, 1])
        for (const z of [-1, 1]) {
          if (view === 'corner' && y === 1 && x === 1 && z === 1) continue;
          corners.push(
            new Vector3(
              (x * doc.w) / 2 + x * WALL_T,
              y ? doc.h + 0.05 : -0.2,
              (z * doc.d) / 2 + z * WALL_T,
            ),
          );
        }
    const top = 0.94 - (2 * this.inset.top) / this.size.y;
    const bottom = -0.94 + (2 * this.inset.bottom) / this.size.y;
    let lo = 2;
    let hi = 90;
    let middle = 0;
    const fits = (d: number) => {
      cam.position.copy(target).addScaledVector(dir, d);
      cam.lookAt(target);
      cam.updateMatrixWorld(true);
      const seen = corners.map((c) => c.clone().project(cam));
      const high = Math.max(...seen.map((p) => p.y));
      const low = Math.min(...seen.map((p) => p.y));
      middle = (high + low) / 2;
      return high - low < top - bottom && seen.every((p) => Math.abs(p.x) < 0.93);
    };
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    fits(hi);
    // Slide the view so the room sits in the middle of the space the controls leave free.
    const slide = (middle - (top + bottom) / 2) * Math.tan((cam.fov * Math.PI) / 360) * hi;
    target.addScaledVector(new Vector3(0, 1, 0).applyQuaternion(cam.quaternion), slide);
    return { position: target.clone().addScaledVector(dir, hi), target, distance: hi };
  }
  private home = { target: new Vector3(), distance: 0 };
  private frameRoom(instant: boolean) {
    const v = this.viewpoint('corner');
    this.controls.minDistance = Math.min(3, v.distance * 0.3);
    this.controls.maxDistance = v.distance * 1.7;
    this.camera.far = v.distance * 2 + 60;
    if (this.home.distance) {
      // Keep the angle and closeness someone has chosen; only allow for the new shape of the view.
      const offset = this.camera.position.clone().sub(this.controls.target);
      const scale = v.distance / this.home.distance;
      const target = v.target
        .clone()
        .add(this.controls.target.clone().sub(this.home.target).multiplyScalar(scale));
      const position = target.clone().addScaledVector(offset, scale);
      this.home = v;
      this.moveTo(position, target, instant ? 0 : 700);
      return;
    }
    this.home = v;
    this.moveTo(v.position, v.target, instant ? 0 : 700);
  }
  setView(view: View) {
    const v = this.viewpoint(view);
    this.moveTo(v.position, v.target, 900);
  }
  private moveTo(position: Vector3, target: Vector3, ms: number) {
    if (!ms || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.update();
      this.fly = null;
    } else
      this.fly = {
        from: this.camera.position.clone(),
        to: position,
        t0: this.controls.target.clone(),
        t1: target,
        start: performance.now(),
        time: ms,
      };
    this.wake();
  }

  private updateWalls() {
    if (!this.doc) return;
    let changed = false;
    const flags = this.uniforms.uWalls.value;
    WALLS.forEach((w, i) => {
      const [ox, oz] = OUTWARD[w];
      const reach = (ox ? this.doc!.w : this.doc!.d) / 2;
      const show = this.camera.position.x * ox + this.camera.position.z * oz < reach + 0.05;
      if (this.walls[w].visible !== show || flags.getComponent(i) !== Number(show)) {
        this.walls[w].visible = show;
        flags.setComponent(i, Number(show));
        changed = true;
      }
    });
    for (const e of this.entries.values()) {
      const show = !(e.item.mount === 'wall' && e.item.wall && !this.walls[e.item.wall].visible);
      if (e.group.visible !== show) {
        e.group.visible = show;
        changed = true;
      }
    }
    if (changed) this.touch();
  }

  /* ───────────── picking and dragging ───────────── */

  private aimRay(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(
      new Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      ),
      this.camera,
    );
  }
  private pick(skip?: Set<string>): { entry: Entry; point: Vector3 } | null {
    const targets = [...this.entries.values()].filter(
      (e) => e.group.visible && !skip?.has(e.item.id),
    );
    let best: { entry: Entry; point: Vector3; score: number } | null = null;
    for (const entry of targets) {
      const hit = this.ray.intersectObject(entry.group, true)[0];
      if (!hit) continue;
      // Rugs lie under everything, so anything else at nearly the same distance wins.
      const score = hit.distance + (entry.item.mount === 'rug' ? 0.05 : 0);
      if (!best || score < best.score) best = { entry, point: hit.point, score };
    }
    return best;
  }
  /** The piece being moved right now. */
  get moving() {
    return this.drag?.moved ? this.drag.id : null;
  }
  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.press) return;
    this.aimRay(e);
    const hit = this.pick();
    this.press = { x: e.clientX, y: e.clientY, id: hit?.entry.item.id ?? null };
    // Pressing the selected piece starts moving it; anywhere else turns the room.
    if (hit && (hit.entry.item.id === this.selected || e.pointerType === 'mouse')) {
      e.stopImmediatePropagation();
      this.canvas.setPointerCapture(e.pointerId);
      const base = this.contact(hit.entry.item);
      const at = new Vector3(hit.entry.item.x, hit.entry.item.y, hit.entry.item.z);
      this.drag = {
        id: hit.entry.item.id,
        offset: base ? at.sub(base) : new Vector3(),
        moved: false,
        pointer: e.pointerId,
      };
    }
  };
  /** Where the pointer meets the plane this piece slides along. */
  private contact(item: RoomItem): Vector3 | null {
    if (item.mount === 'wall' && item.wall) return this.wallHit(item.wall);
    return this.ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -item.y), new Vector3());
  }
  private wallHit(wall: Wall): Vector3 | null {
    const [ox, oz] = OUTWARD[wall];
    const reach = (ox ? this.doc!.w : this.doc!.d) / 2;
    return this.ray.ray.intersectPlane(new Plane(new Vector3(-ox, 0, -oz), reach), new Vector3());
  }
  private hoverAt = 0;
  private onMove = (e: PointerEvent) => {
    if (this.drag && e.pointerId === this.drag.pointer) {
      if (
        !this.drag.moved &&
        this.press &&
        Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) < 5
      )
        return;
      if (!this.drag.moved) {
        this.drag.moved = true;
        // The page hears about the selection on release, so its panel does not resize the view mid-drag.
        this.select(this.drag.id);
      }
      this.aimRay(e);
      const next = this.dragged(this.entries.get(this.drag.id)?.item);
      if (next) this.options.events?.onDrag?.(next);
      return;
    }
    if (e.pointerType !== 'mouse' || this.press || performance.now() - this.hoverAt < 60) return;
    this.hoverAt = performance.now();
    this.aimRay(e);
    const id = this.pick()?.entry.item.id ?? null;
    this.canvas.style.cursor = id ? 'grab' : '';
    this.options.events?.onHover?.(id);
  };
  private onUp = (e: PointerEvent) => {
    const press = this.press;
    this.press = null;
    const drag = this.drag;
    this.drag = null;
    if (drag?.moved) {
      this.options.events?.onSelect?.(drag.id);
      const item = this.entries.get(drag.id)?.item;
      if (item) this.options.events?.onDrop?.(item);
      this.touch();
      return;
    }
    if (
      press &&
      Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6 &&
      e.type === 'pointerup'
    ) {
      this.select(press.id);
      this.options.events?.onSelect?.(press.id);
    }
  };

  private dragged(item?: RoomItem): RoomItem | null {
    const doc = this.doc;
    if (!item || !doc || !this.drag) return null;
    if (item.mount === 'wall') {
      // Slide along whichever standing wall the pointer is over.
      let best: { wall: Wall; p: Vector3; d: number } | null = null;
      for (const w of WALLS) {
        if (!this.walls[w].visible) continue;
        const p = this.wallHit(w);
        if (!p) continue;
        const u = w === 'n' || w === 's' ? p.x : p.z;
        if (Math.abs(u) > wallLength(doc, w) / 2 + 0.02 || p.y > doc.h + 0.4 || p.y < -0.4)
          continue;
        const d = p.distanceTo(this.ray.ray.origin);
        if (!best || d < best.d) best = { wall: w, p, d };
      }
      if (!best) return null;
      const u = best.wall === 'n' || best.wall === 's' ? best.p.x : best.p.z;
      const same = best.wall === item.wall;
      const du = same
        ? item.wall === 'n' || item.wall === 's'
          ? this.drag.offset.x
          : this.drag.offset.z
        : 0;
      if (!same) {
        this.drag.offset.x = this.drag.offset.z = 0;
      }
      return keepInside(doc, {
        ...item,
        wall: best.wall,
        y: best.p.y + this.drag.offset.y,
        ...onWall(doc, best.wall, u + du),
      });
    }
    if (item.mount === 'surface') {
      const own = new Set([item.id, ...dependants(doc.items, item.id).map((i) => i.id)]);
      const hit = this.pick(own);
      if (hit) {
        const spot = this.standOn(hit.entry, hit.point);
        if (spot)
          return keepInside(doc, {
            ...item,
            x: hit.point.x,
            z: hit.point.z,
            y: spot.y,
            parent: hit.entry.item.id,
          });
      }
      const p = this.ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3());
      return p ? keepInside(doc, { ...item, x: p.x, z: p.z, y: 0, parent: undefined }) : null;
    }
    const p = this.contact(item);
    if (!p) return null;
    let next = keepInside(doc, {
      ...item,
      x: p.x + this.drag.offset.x,
      z: p.z + this.drag.offset.z,
    });
    if (item.mount === 'floor') {
      // Settle flush against a wall when close to it.
      const [hx, hz] = halfExtents(next);
      const gap = 0.1;
      if (next.x - hx + doc.w / 2 < gap) next = { ...next, x: -doc.w / 2 + hx };
      if (doc.w / 2 - next.x - hx < gap) next = { ...next, x: doc.w / 2 - hx };
      if (next.z - hz + doc.d / 2 < gap) next = { ...next, z: -doc.d / 2 + hz };
      if (doc.d / 2 - next.z - hz < gap) next = { ...next, z: doc.d / 2 - hz };
    }
    return next;
  }
  /** The flat place on a piece nearest to a point on it. */
  private standOn(e: Entry, point: Vector3): { y: number } | null {
    const local = point.clone().applyMatrix4(e.group.matrixWorld.clone().invert());
    let best: number | null = null;
    for (const s of e.model.surfaces) {
      if (Math.abs(local.x - s.x) > s.w / 2 || Math.abs(local.z - s.z) > s.d / 2) continue;
      if (best === null || Math.abs(s.y - local.y) < Math.abs(best - local.y)) best = s.y;
    }
    return best === null ? null : { y: best + e.item.y };
  }

  select(id: string | null) {
    this.selected = id;
    this.redraw();
  }
  /** Screen position (CSS pixels inside the canvas) of a point in the room. */
  project(x: number, y: number, z: number) {
    const p = new Vector3(x, y, z).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.size.x, y: ((1 - p.y) / 2) * this.size.y, behind: p.z > 1 };
  }
  isVisible(id: string) {
    return !!this.entries.get(id)?.group.visible;
  }

  /* ───────────── frame loop ───────────── */

  private resize() {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    const w = Math.max(2, Math.round(box.width));
    const h = Math.max(2, Math.round(box.height));
    if (this.capturing || (w === this.size.x && h === this.size.y)) return;
    this.size.set(w, h);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.allocate(this.renderer.domElement.width, this.renderer.domElement.height);
    if (this.doc) this.frameRoom(true);
    this.wake();
  }
  private allocate(w: number, h: number) {
    this.uniforms.uRes.value.set(w, h);
    this.post.resize(w, h);
    this.refiner?.resize(w, h);
  }

  /** Something in the room moved or changed. */
  private touch(hard = false) {
    this.bvhDirty = true;
    this.shadowsDirty = true;
    this.bounceDirty = true;
    this.bounce.disturb(hard);
    this.wake();
  }
  private bounceDirty = true;
  private wake = () => {
    this.stillSince = performance.now();
    this.dirtyUntil = this.stillSince + 400;
    this.refiner?.reset();
    if (!this.pending && this.alive) this.pending = requestAnimationFrame(this.loop);
  };
  /** Draws one more frame, for overlays that changed without the room changing. */
  redraw() {
    if (!this.pending && this.alive) this.pending = requestAnimationFrame(this.loop);
  }
  /** Pauses drawing while the canvas is scrolled out of view. */
  setVisible(v: boolean) {
    this.visible = v;
    if (v) this.wake();
  }

  private traceMeshes(): Mesh[] {
    const out: Mesh[] = [];
    this.scene.traverseVisible((o) => {
      if (o instanceof Mesh && o !== this.ground && !o.userData.pane)
        out.push(o.geometry.index ? flat(o) : o);
    });
    return out;
  }
  private syncBoxes() {
    const list: { box: GiBox; world: Matrix4 }[] = [];
    for (const w of WALLS)
      if (this.walls[w].visible)
        for (const m of this.walls[w].children)
          for (const box of (m.userData.boxes as GiBox[] | undefined) ?? [])
            list.push({ box, world: m.matrixWorld });
    for (const e of this.entries.values())
      if (e.group.visible)
        for (const box of e.model.boxes) list.push({ box, world: e.group.matrixWorld });
    this.bounce.setBoxes(list);
  }

  private loop = () => {
    this.pending = 0;
    if (!this.alive || this.capturing) return;
    const now = performance.now();
    if (this.fly) {
      const t = Math.min(1, (now - this.fly.start) / this.fly.time);
      const k = 1 - Math.pow(1 - t, 3);
      // Swing around the room rather than cutting straight through it.
      const a = this.fly.from.clone().sub(this.fly.t0);
      const b = this.fly.to.clone().sub(this.fly.t1);
      const pa = Math.atan2(a.x, a.z);
      let pb = Math.atan2(b.x, b.z);
      if (pb - pa > Math.PI) pb -= Math.PI * 2;
      if (pa - pb > Math.PI) pb += Math.PI * 2;
      const ea = Math.acos(MathUtils.clamp(a.y / a.length(), -1, 1));
      const eb = Math.acos(MathUtils.clamp(b.y / b.length(), -1, 1));
      this.controls.target.lerpVectors(this.fly.t0, this.fly.t1, k);
      this.camera.position
        .setFromSphericalCoords(
          MathUtils.lerp(a.length(), b.length(), k),
          MathUtils.lerp(ea, eb, k),
          MathUtils.lerp(pa, pb, k),
        )
        .add(this.controls.target);
      if (t >= 1) this.fly = null;
    }
    this.controls.update();
    this.camera.updateMatrixWorld();
    if (!this.lastView.equals(this.camera.matrixWorld)) {
      this.lastView.copy(this.camera.matrixWorld);
      this.updateWalls();
      this.stillSince = now;
      this.dirtyUntil = now + 400;
      this.refiner?.reset();
    }
    this.draw(now);
    this.frame++;
    this.options.events?.onFrame?.();
    const refining = this.canRefine() && this.refiner!.samples < REFINE_SAMPLES;
    if (
      this.visible &&
      !document.hidden &&
      (now < this.dirtyUntil || this.fly || this.drag || this.bounce.busy || refining)
    )
      this.pending = requestAnimationFrame(this.loop);
  };

  private canRefine() {
    return this.refineAllowed && !!this.refiner && !this.drag;
  }

  private draw(now: number) {
    if (!this.doc) return;
    if (this.bounceDirty) {
      this.syncBoxes();
      this.bounceDirty = false;
    }
    for (let i = 0; i < (this.bounce.busy ? 2 : 0); i++) this.bounce.step(this.renderer);
    if (this.shadowsDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowsDirty = false;
    }
    const still = this.canRefine() && now - this.stillSince > 260;
    if (still && this.bvhDirty && this.refiner) {
      this.refiner.build(this.traceMeshes());
      this.bvhDirty = false;
    }
    const refine = still && !this.bvhDirty && this.refiner!.ready;
    if (refine && this.refiner!.samples < REFINE_SAMPLES) this.refineOnce();
    const samples = refine ? this.refiner!.samples : 0;
    const want = MathUtils.smoothstep(samples, 6, 60);
    this.mix = want;
    if (this.mix < 0.999) this.drawBeauty();
    this.post.render(
      this.renderer,
      this.camera,
      samples ? this.refiner!.texture : null,
      this.mix,
      null,
    );
    this.options.events?.onRefine?.(this.refineAllowed ? Math.min(1, samples / REFINE_SAMPLES) : 1);
  }
  private refineOnce() {
    this.refiner!.sample(
      this.renderer,
      this.scene,
      this.camera,
      this.camera.position.distanceTo(this.controls.target),
    );
  }
  private drawBeauty() {
    this.renderer.setRenderTarget(this.post.beauty);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
  }

  private roomCorners() {
    const { w, d, h } = this.doc!;
    return [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((z) =>
        (x === 1 && z === 1 ? [-0.2] : [-0.2, h + 0.05]).map(
          (y) => new Vector3(x * (w / 2 + WALL_T), y, z * (d / 2 + WALL_T)),
        ),
      ),
    );
  }
  private inFrame(point: Vector3, edge: number) {
    const p = point.clone().project(this.camera);
    return Math.abs(p.x) <= edge && Math.abs(p.y) <= edge;
  }

  /** Renders a finished picture of the room, off to the side of the live view. */
  async photo(
    width: number,
    height: number,
    samples = 220,
    onProgress?: (p: number) => void,
  ): Promise<Blob> {
    if (!this.doc) throw new Error('There is no room to photograph yet.');
    // Settle the view first: no frame may have been drawn since the last change.
    if (this.fly) {
      this.camera.position.copy(this.fly.to);
      this.controls.target.copy(this.fly.t1);
      this.fly = null;
    }
    this.controls.update();
    this.camera.updateMatrixWorld();
    this.updateWalls();
    this.capturing = true;
    const view = this.camera.position.clone();
    const ratio = this.renderer.getPixelRatio();
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      const seen = this.roomCorners().filter((c) => this.inFrame(c, 1));
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.allocate(width, height);
      // A narrower picture: step back only as far as it takes to keep what was in view.
      const away = view.clone().sub(this.controls.target);
      for (let k = 1; k <= 1.8 && !seen.every((c) => this.inFrame(c, 0.94)); k += 0.02) {
        this.camera.position.copy(this.controls.target).addScaledVector(away, k);
        this.camera.updateMatrixWorld();
      }
      this.syncBoxes();
      while (this.bounce.busy) this.bounce.step(this.renderer);
      this.renderer.shadowMap.needsUpdate = true;
      this.drawBeauty();
      let done = 0;
      if (this.refineAllowed && this.refiner) {
        await this.refiner.compile(this.renderer);
        this.refiner.build(this.traceMeshes());
        while (done < samples) {
          for (let i = 0; i < 4 && done < samples; i++, done++) this.refineOnce();
          onProgress?.(done / samples);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      this.post.render(
        this.renderer,
        this.camera,
        done ? this.refiner!.texture : null,
        done ? 1 : 0,
        null,
      );
      return await new Promise<Blob>((resolve, reject) =>
        this.canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('The picture could not be saved.'))),
          'image/webp',
          0.92,
        ),
      );
    } finally {
      this.capturing = false;
      this.camera.position.copy(view);
      this.renderer.setPixelRatio(ratio);
      const s = this.size.clone();
      this.size.set(0, 0);
      this.renderer.setSize(s.x, s.y, false);
      this.size.copy(s);
      this.camera.aspect = s.x / s.y;
      this.camera.updateProjectionMatrix();
      this.allocate(this.renderer.domElement.width, this.renderer.domElement.height);
      this.touch();
    }
  }

  dispose() {
    this.alive = false;
    cancelAnimationFrame(this.pending);
    this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.wake);
    this.canvas.removeEventListener('pointerdown', this.onDown, { capture: true });
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
    this.controls.dispose();
    this.bounce.dispose();
    this.refiner?.dispose();
    this.post.dispose();
    this.base.dispose();
    this.pane.dispose();
    this.lampShadow.dispose();
    for (const m of this.pictures.values()) m.dispose();
    this.renderer.dispose();
  }
}

/** Planes used for pictures are indexed; the tracer wants plain triangles. */
function flat(m: Mesh): Mesh {
  const out = new Mesh(m.geometry.toNonIndexed());
  out.matrixWorld.copy(m.matrixWorld);
  return out;
}

/** Shadows from lamps, minus the lamps' own glowing shades and bulbs. */
function lampShadowMaterial() {
  const m = new MeshDistanceMaterial();
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 surf;')
      .replace(/}\s*$/, 'if (surf.z != 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n}');
  };
  return m;
}
