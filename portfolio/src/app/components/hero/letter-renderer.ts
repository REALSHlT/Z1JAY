import {
  BufferGeometry, Camera, CanvasTexture, Color, DoubleSide, Group, HalfFloatType, Mesh, MeshBasicMaterial,
  Path, PerspectiveCamera, PlaneGeometry, SRGBColorSpace, Scene, ShaderMaterial, Shape, ShapeGeometry,
  Texture, TextureLoader, Vector2, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { LETTERS, Letter, Pose, clamp, glyph } from './letters';

/** 一個字母裡要放的作品：圖片網址，以及窄幅裁切時要保住的水平位置（0–1） */
export type Art = { url: string; focus: number };

export type LetterColors = { paper: string; ink: string; accent: string };

type Unit = {
  group: Group;
  mesh: Mesh<BufferGeometry, MeshBasicMaterial | ShaderMaterial>;
  flat: MeshBasicMaterial;
  art: ShaderMaterial;
  w: number;
  h: number;
};

/** 筆刷點：x、y、剩餘強度 */
type Dot = [number, number, number];

/** 遮罩畫布縮成 1/6 — 邊緣本來就要糊，解析度低反而省 */
const MASK_SCALE = 6;
const MAX_DOTS = 110;
/** 兩個筆刷點至少隔這麼久 — 更新率高的螢幕才不會塞爆、讓痕跡變短 */
const DOT_INTERVAL_MS = 12;
const MAX_PIXEL_RATIO = 1.75;

const ART_VERTEX = `
varying vec3 vP;
void main() {
  vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

/** 把作品以 cover 的方式填進字母的外框 */
const ART_FRAGMENT = `
varying vec3 vP;
uniform sampler2D map;
uniform vec2 size;
uniform float ratio, focus;
void main() {
  vec2 p = vP.xy / size + .5;
  float a = size.x / size.y;
  if (a < ratio) p.x = (p.x - .5) * a / ratio + clamp(focus, .5 * a / ratio, 1. - .5 * a / ratio);
  else p.y = (p.y - .5) * ratio / a + .5;
  gl_FragColor = vec4(texture2D(map, clamp(p, 0., 1.)).rgb, 1.);
  #include <colorspace_fragment>
}`;

const MELT_VERTEX = `
varying vec2 v;
void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/** 遮罩邊緣加上流動的雜訊，看起來像融開而不是一個圓 */
const MELT_FRAGMENT = `
varying vec2 v;
uniform sampler2D art, mask;
uniform float time, aspect;
void main() {
  vec2 q = v * vec2(aspect, 1.);
  q += .05 * vec2(sin(q.y * 9. + time * .9), cos(q.x * 8. - time * .8));
  float n = sin(q.x * 11. + time) * sin(q.y * 10. - time * 1.2) + .45 * sin(q.x * 23. - time * 1.5 + q.y * 17.);
  float r = texture2D(mask, v).r;
  float a = smoothstep(.42, .45, r + n * .2 * smoothstep(0., .35, r));
  if (a < .01) discard;
  gl_FragColor = vec4(texture2D(art, v).rgb, a);
  #include <colorspace_fragment>
}`;

/**
 * 首屏大字的 WebGL 繪製層。
 *
 * 由 hero.ts 動態 import — three.js 不進首包，載好之前畫面由同形狀的 SVG 頂著。
 * 這裡沒有自己的 rAF：每一幀由 MotionService 的迴圈透過 hero.ts 呼叫 render()。
 */
export class LetterRenderer {
  private readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(28, 1, 10, 9000);
  private readonly units: Unit[];
  private readonly paper: Color;

  private readonly loader = new TextureLoader();
  private readonly textures = new Map<string, Texture>();

  private readonly mask = document.createElement('canvas');
  private readonly maskPen = this.mask.getContext('2d')!;
  private readonly maskMap = new CanvasTexture(this.mask);
  private readonly brushTip = softDot();
  private readonly artTarget = new WebGLRenderTarget(4, 4, { samples: 4, type: HalfFloatType });
  private readonly melt: ShaderMaterial;
  private readonly overlay = new Scene();
  private readonly overlayCamera = new Camera();

  private readonly dots: Dot[] = [];
  private lastDotAt = 0;
  private readonly flood = { on: false, amount: 0, x: 0, y: 0 };

  private W = 1;
  private H = 1;

  /** 不支援 WebGL 時 three 會直接拋錯，由呼叫端接住並留在 SVG */
  constructor(canvas: HTMLCanvasElement, colors: LetterColors) {
    this.gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(Math.min(devicePixelRatio, MAX_PIXEL_RATIO));
    this.paper = new Color(colors.paper);

    this.units = LETTERS.map((letter) => {
      const flat = new MeshBasicMaterial({
        side: DoubleSide,
        color: new Color(letter === '1' ? colors.accent : colors.ink),
      });
      const art = new ShaderMaterial({
        side: DoubleSide,
        vertexShader: ART_VERTEX,
        fragmentShader: ART_FRAGMENT,
        uniforms: {
          map: { value: null }, size: { value: new Vector2(1, 1) }, ratio: { value: 1.6 }, focus: { value: 0.5 },
        },
      });
      const mesh = new Mesh<BufferGeometry, MeshBasicMaterial | ShaderMaterial>(new BufferGeometry(), flat);
      const group = new Group();
      group.add(mesh);
      this.scene.add(group);
      return { group, mesh, flat, art, w: 0, h: 0 };
    });

    this.melt = new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: MELT_VERTEX,
      fragmentShader: MELT_FRAGMENT,
      uniforms: {
        art: { value: this.artTarget.texture }, mask: { value: this.maskMap }, time: { value: 0 }, aspect: { value: 1 },
      },
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.melt);
    quad.frustumCulled = false;
    this.overlay.add(quad);
  }

  resize(W: number, H: number): void {
    this.W = W;
    this.H = H;
    this.gl.setSize(W, H, false);
    const ratio = this.gl.getPixelRatio();
    this.artTarget.setSize(Math.round(W * ratio), Math.round(H * ratio));

    // 鏡頭距離剛好讓 z=0 平面上 1 單位 = 1px
    this.camera.aspect = W / H;
    this.camera.position.z = H / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.camera.updateProjectionMatrix();

    this.mask.width = Math.round(W / MASK_SCALE);
    this.mask.height = Math.round(H / MASK_SCALE);
    this.maskMap.dispose(); // 尺寸變了，GPU 端的貼圖要重建
  }

  /** 換一組作品，依序放進五個字母 */
  dress(set: readonly Art[]): void {
    set.forEach((art, i) => {
      const { uniforms } = this.units[i].art;
      uniforms['map'].value = this.texture(art.url);
      uniforms['focus'].value = art.focus;
    });
  }

  /** 先抓好其他幾組，滑到毛玻璃上時才不會等圖 */
  preload(sets: readonly (readonly Art[])[]): void {
    for (const art of sets.flat()) this.texture(art.url);
  }

  /** 在這個位置把字融開 */
  brush(x: number, y: number): void {
    const now = performance.now();
    if (now - this.lastDotAt < DOT_INTERVAL_MS) return;
    this.lastDotAt = now;
    this.dots.push([x, y, 1]);
    if (this.dots.length > MAX_DOTS) this.dots.shift();
  }

  /** 從這個位置往外擴散，直到整組字都換成作品 */
  startFlood(x: number, y: number): void {
    Object.assign(this.flood, { on: true, amount: 0, x, y });
  }

  stopFlood(): void {
    this.flood.on = false;
  }

  /**
   * @param step 距離上一幀經過幾個 1/60 秒
   * @param decay 筆刷每 1/60 秒消退多少 — 自動巡遊時慢一點，痕跡才連得起來
   * @param brushSize 筆刷半徑（px）
   */
  render(poses: readonly Pose[], seconds: number, step: number, decay: number, brushSize: number): void {
    poses.forEach((pose, i) => this.place(this.units[i], LETTERS[i], pose, i % 2 ? 1 : -1));

    for (const u of this.units) u.mesh.material = u.flat;
    this.draw(null);

    this.fade(step, decay);
    if (!this.dots.length && this.flood.amount === 0) return;

    this.paintMask(brushSize);
    for (const u of this.units) {
      const image = (u.art.uniforms['map'].value as Texture | null)?.image as HTMLImageElement | undefined;
      if (image?.width) u.art.uniforms['ratio'].value = image.width / image.height;
      u.mesh.material = u.art;
    }
    this.draw(this.artTarget);

    this.melt.uniforms['time'].value = seconds;
    this.melt.uniforms['aspect'].value = this.W / this.H;
    this.gl.setRenderTarget(null);
    this.gl.autoClear = false;
    this.gl.render(this.overlay, this.overlayCamera);
    this.gl.autoClear = true;
  }

  dispose(): void {
    for (const u of this.units) {
      u.mesh.geometry.dispose();
      u.flat.dispose();
      u.art.dispose();
    }
    for (const t of this.textures.values()) t.dispose();
    this.maskMap.dispose();
    this.artTarget.dispose();
    this.melt.dispose();
    this.gl.dispose();
  }

  // ── 內部 ──────────────────────────────────────────────────────────────────

  private place(u: Unit, letter: Letter, { rect: [x, y, w, h], turn }: Pose, dir: number): void {
    // 小於半像素的變化看不出來，不重建形狀
    if (Math.abs(w - u.w) > 0.4 || Math.abs(h - u.h) > 0.4) {
      u.w = w;
      u.h = h;
      u.mesh.geometry.dispose();
      u.mesh.geometry = new ShapeGeometry(toShape(letter, w, h), 16).translate(-w / 2, -h / 2, 0);
      (u.art.uniforms['size'].value as Vector2).set(w, h);
    }
    u.group.position.set(x + w / 2 - this.W / 2, this.H / 2 - y - h / 2, turn * 60 * dir);
    u.group.rotation.set(turn * 0.9 * dir, turn * 0.5, 0);
  }

  private draw(target: WebGLRenderTarget | null): void {
    this.gl.setRenderTarget(target);
    this.gl.setClearColor(this.paper, 1);
    this.gl.render(this.scene, this.camera);
  }

  private fade(step: number, decay: number): void {
    const { flood, dots } = this;
    flood.amount = clamp(flood.amount + (flood.on ? 0.022 : -0.035) * step);
    for (let i = dots.length; i--;) {
      dots[i][2] -= decay * step;
      if (dots[i][2] <= 0) dots.splice(i, 1);
    }
  }

  private paintMask(brushSize: number): void {
    const { maskPen: pen, mask, flood } = this;
    pen.globalAlpha = 1;
    pen.globalCompositeOperation = 'source-over';
    pen.fillStyle = '#000';
    pen.fillRect(0, 0, mask.width, mask.height);

    pen.globalCompositeOperation = 'lighter';
    pen.globalAlpha = 0.55;
    for (const [x, y, strength] of this.dots) {
      const r = (brushSize * strength) / MASK_SCALE;
      pen.drawImage(this.brushTip, x / MASK_SCALE - r, y / MASK_SCALE - r, r * 2, r * 2);
    }

    if (flood.amount > 0) {
      const eased = flood.amount * flood.amount * (3 - 2 * flood.amount);
      pen.globalAlpha = 1;
      pen.fillStyle = '#fff';
      pen.beginPath();
      // 除以比 MASK_SCALE 小的數，確保最後一定蓋過最遠的角落
      pen.arc(flood.x / MASK_SCALE, flood.y / MASK_SCALE, (eased * Math.hypot(this.W, this.H)) / 5, 0, Math.PI * 2);
      pen.fill();
    }
    this.maskMap.needsUpdate = true;
  }

  private texture(url: string): Texture {
    let t = this.textures.get(url);
    if (!t) {
      t = this.loader.load(url);
      t.colorSpace = SRGBColorSpace;
      this.textures.set(url, t);
    }
    return t;
  }
}

/** 字形指令 → three 的 Shape（第一段外框，其餘挖空） */
function toShape(letter: Letter, w: number, h: number): Shape {
  const shape = new Shape();
  let pen: Path = shape;
  let contours = 0;
  for (const c of glyph(letter, w, h)) {
    switch (c[0]) {
      case 'M':
        if (contours++) {
          pen = new Path();
          shape.holes.push(pen);
        }
        pen.moveTo(c[1], c[2]);
        break;
      case 'L': pen.lineTo(c[1], c[2]); break;
      case 'Q': pen.quadraticCurveTo(c[1], c[2], c[3], c[4]); break;
      case 'Z': pen.closePath(); break;
    }
  }
  return shape;
}

/** 邊緣柔和的圓點，當筆刷尖 */
function softDot(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const pen = c.getContext('2d')!;
  const g = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,.95)');
  g.addColorStop(0.45, 'rgba(255,255,255,.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = g;
  pen.fillRect(0, 0, 64, 64);
  return c;
}
