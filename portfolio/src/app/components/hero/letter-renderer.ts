import { LETTERS, Pose, clamp, glyph } from './letters';

/** 一個字母裡要放的作品：圖片網址，以及窄幅裁切時要保住的水平位置（0–1） */
export type Art = { url: string; focus: number };

/** 每個顏色是三個 0–1 的數字 */
export type LetterColors = Record<'paper' | 'ink' | 'accent', number[]>;

type Picture = { map: WebGLTexture | null; ratio: number };

type Unit = { ink: number[]; picture?: Picture; focus: number };

/** 筆刷點：x、y、剩餘強度 */
type Dot = [number, number, number];

/** 遮罩縮成 1/6 — 邊緣本來就要糊，解析度低反而省 */
const MASK_SCALE = 6;
const MAX_DOTS = 110;
/** 兩個筆刷點至少隔這麼久 — 更新率高的螢幕才不會塞爆、讓痕跡變短 */
const DOT_INTERVAL_MS = 12;
const MAX_PIXEL_RATIO = 1.75;
/** 一段曲線切成幾截直線 */
const CURVE_STEPS = 16;
/** 鏡頭的垂直視角（度） */
const FOV = 28;

const LETTER_VERTEX = `#version 300 es
in vec2 p;                 // 以字母中心為原點，y 向上
uniform vec3 at;           // 字母中心，以畫面中心為原點
uniform vec2 tilt, view;   // 繞 x、y 軸轉的角度；畫面寬高
uniform float eye;         // 鏡頭離畫面多遠，z=0 的平面上 1 單位剛好是 1px
out vec2 q;
void main() {
  q = p;
  vec2 s = sin(tilt), c = cos(tilt);
  float z = -p.x * s.y;
  vec3 v = at + vec3(p.x * c.y, p.y * c.x - z * s.x, p.y * s.x + z * c.x);
  gl_Position = vec4(v.xy * 2. * eye / view, 0., eye - v.z);
}`;

/** 平常是純色；融開的地方換成作品，作品以 cover 的方式填滿字母的外框 */
const LETTER_FRAGMENT = `#version 300 es
precision highp float;
in vec2 q;
out vec4 color;
uniform vec3 ink;
uniform bool open;
uniform sampler2D art, mask;
uniform vec2 view, size;
uniform vec3 flood;        // 圓心與半徑
uniform float pixel, ratio, focus, time;
void main() {
  color = vec4(ink, 1.);
  if (!open) return;

  vec2 v = gl_FragCoord.xy / pixel;
  float r = texture(mask, v / view).r;
  r = min(1., r + clamp((flood.z - distance(v, flood.xy)) / 6. + .5, 0., 1.));

  // 遮罩邊緣加上流動的雜訊，看起來像融開而不是一個圓
  vec2 w = v / view.y;
  w += .05 * vec2(sin(w.y * 9. + time * .9), cos(w.x * 8. - time * .8));
  float n = sin(w.x * 11. + time) * sin(w.y * 10. - time * 1.2) + .45 * sin(w.x * 23. - time * 1.5 + w.y * 17.);
  float a = smoothstep(.42, .45, r + n * .2 * smoothstep(0., .35, r));

  vec2 uv = q / size * vec2(1., -1.) + .5;
  float k = size.x / size.y / ratio;
  if (k < 1.) uv.x = (uv.x - .5) * k + clamp(focus, .5 * k, 1. - .5 * k);
  else uv.y = (uv.y - .5) / k + .5;
  color.rgb = mix(ink, texture(art, uv).rgb, a);
}`;

const DOT_VERTEX = `#version 300 es
in vec3 dot;               // x、y、直徑
uniform vec2 view;
void main() {
  gl_Position = vec4(dot.x / view.x * 2. - 1., 1. - dot.y / view.y * 2., 0., 1.);
  gl_PointSize = dot.z;
}`;

/** 邊緣柔和的圓點，疊在一起會越來越亮 */
const DOT_FRAGMENT = `#version 300 es
precision mediump float;
out vec4 color;
void main() {
  float d = length(gl_PointCoord * 2. - 1.);
  color = vec4(.55 * (d < .45 ? mix(.95, .5, d / .45) : max(0., .5 * (1. - d) / .55)));
}`;

/**
 * 首屏大字的 WebGL 繪製層。
 *
 * 只畫五個平面的形狀，所以直接寫 WebGL，不用 three.js（那要多下載一百多 KB）。
 * 形狀用模板緩衝畫：先把輪廓拆成扇形的三角形，蓋過奇數次的地方就是字的裡面，
 * 再補一塊方形上色。字每一幀都在伸縮，這樣不用每次重新切割形狀，挖空也自然成立。
 *
 * 這裡沒有自己的 rAF：每一幀由 MotionService 的迴圈透過 hero.ts 呼叫 render()。
 */
export class LetterRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly units: Unit[];
  private readonly pictures = new Map<string, Picture>();

  private readonly letter: Program;
  private readonly dot: Program;
  private readonly shape = new Float32Array(8192);
  private readonly shapeBuffer: WebGLBuffer;
  private readonly tips = new Float32Array(MAX_DOTS * 3);
  private readonly tipBuffer: WebGLBuffer;
  private readonly mask: WebGLTexture;
  private readonly maskTarget: WebGLFramebuffer;
  private maskW = 1;
  private maskH = 1;

  private readonly dots: Dot[] = [];
  private lastDotAt = 0;
  private readonly flood = { on: false, amount: 0, x: 0, y: 0 };

  private W = 1;
  private H = 1;
  private ratio = 1;
  private disposed = false;

  /** 不支援 WebGL2 時直接拋錯，由呼叫端接住並留在 SVG */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly colors: LetterColors) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: false, stencil: true });
    if (!gl) throw new Error('WebGL2 不支援');
    this.gl = gl;
    this.units = LETTERS.map((l) => ({ ink: l === '1' ? colors.accent : colors.ink, focus: .5 }));

    this.letter = new Program(gl, LETTER_VERTEX, LETTER_FRAGMENT, 'p');
    this.dot = new Program(gl, DOT_VERTEX, DOT_FRAGMENT, 'dot');
    this.shapeBuffer = gl.createBuffer();
    this.tipBuffer = gl.createBuffer();
    gl.enableVertexAttribArray(0); // 兩支程式都只有一個輸入，固定放在 0 號

    this.mask = gl.createTexture();
    this.maskTarget = gl.createFramebuffer();
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.stencilMask(1);
  }

  resize(W: number, H: number): void {
    const { gl } = this;
    this.W = W;
    this.H = H;
    this.ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    this.canvas.width = Math.round(W * this.ratio);
    this.canvas.height = Math.round(H * this.ratio);

    this.maskW = Math.max(1, Math.round(W / MASK_SCALE));
    this.maskH = Math.max(1, Math.round(H / MASK_SCALE));
    gl.bindTexture(gl.TEXTURE_2D, this.mask);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.maskW, this.maskH, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    this.smooth(gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.mask, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** 換一組作品，依序放進五個字母 */
  dress(set: readonly Art[]): void {
    set.forEach((art, i) => Object.assign(this.units[i], { picture: this.picture(art.url), focus: art.focus }));
  }

  /** 先抓好其他幾組，滑到毛玻璃上時才不會等圖 */
  preload(sets: readonly (readonly Art[])[]): void {
    for (const art of sets.flat()) this.picture(art.url);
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
    const { gl, flood, W, H } = this;
    this.fade(step, decay);
    const melting = this.dots.length > 0 || flood.amount > 0;
    if (melting) this.paintMask(brushSize);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const [r, g, b] = this.colors.paper;
    gl.clearColor(r, g, b, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    const { at } = this.letter;
    gl.useProgram(this.letter.id);
    gl.uniform2f(at('view'), W, H);
    gl.uniform1f(at('eye'), H / 2 / Math.tan((FOV * Math.PI) / 360));
    gl.uniform1f(at('pixel'), this.ratio);
    gl.uniform1f(at('time'), seconds);
    gl.uniform1i(at('mask'), 1);
    const eased = flood.amount * flood.amount * (3 - 2 * flood.amount);
    // 乘上比 1 大的數，確保最後一定蓋過最遠的角落；沒有擴散時圓縮到畫面外
    gl.uniform3f(at('flood'), flood.x, H - flood.y, eased ? eased * Math.hypot(W, H) * 1.2 : -99);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.mask);
    gl.activeTexture(gl.TEXTURE0);

    // 一次算好五個字的三角形再整包送出去
    let used = 0;
    const parts = poses.map(({ rect: [x, y, w, h], turn }, i) => {
      const from = used;
      used = this.trace(glyph(LETTERS[i], w, h), w, h, used);
      const dir = i % 2 ? 1 : -1;
      return { i, w, h, turn, dir, x: x + w / 2 - W / 2, y: H / 2 - y - h / 2, z: turn * 60 * dir, from, cover: used - 12 };
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.shape.subarray(0, used), gl.STREAM_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.enable(gl.STENCIL_TEST);
    // 換構圖時字會交錯，遠的先畫
    for (const p of parts.sort((a, b) => a.z - b.z)) {
      const { ink, picture, focus } = this.units[p.i];
      gl.uniform3f(at('at'), p.x, p.y, p.z);
      gl.uniform2f(at('tilt'), p.turn * .9 * p.dir, p.turn * .5);

      gl.colorMask(false, false, false, false);
      gl.stencilFunc(gl.ALWAYS, 0, 1);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      gl.uniform1i(at('open'), 0);
      gl.drawArrays(gl.TRIANGLES, p.from / 2, (p.cover - p.from) / 2);

      gl.colorMask(true, true, true, true);
      gl.stencilFunc(gl.NOTEQUAL, 0, 1);
      gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
      gl.uniform3fv(at('ink'), ink);
      if (melting && picture?.map) {
        gl.uniform1i(at('open'), 1);
        gl.uniform2f(at('size'), p.w, p.h);
        gl.uniform1f(at('ratio'), picture.ratio);
        gl.uniform1f(at('focus'), focus);
        gl.bindTexture(gl.TEXTURE_2D, picture.map);
      }
      gl.drawArrays(gl.TRIANGLES, p.cover / 2, 6);
    }
    gl.disable(gl.STENCIL_TEST);
  }

  dispose(): void {
    const { gl } = this;
    this.disposed = true;
    for (const p of this.pictures.values()) gl.deleteTexture(p.map);
    gl.deleteTexture(this.mask);
    gl.deleteFramebuffer(this.maskTarget);
    gl.deleteBuffer(this.shapeBuffer);
    gl.deleteBuffer(this.tipBuffer);
    gl.deleteProgram(this.letter.id);
    gl.deleteProgram(this.dot.id);
  }

  // ── 內部 ──────────────────────────────────────────────────────────────────

  /** 把字形寫進 shape（從 used 開始）：每段輪廓一把扇形，最後接一塊蓋住整個字的方形。回傳寫到哪裡 */
  private trace(path: ReturnType<typeof glyph>, w: number, h: number, used: number): number {
    const out = this.shape;
    // 字形的原點在左下角，畫的時候以中心為原點
    const put = (x: number, y: number) => {
      out[used++] = x - w / 2;
      out[used++] = y - h / 2;
    };
    let ax = 0, ay = 0, px = 0, py = 0;
    const line = (x: number, y: number) => {
      put(ax, ay);
      put(px, py);
      put(x, y);
      px = x;
      py = y;
    };
    for (const c of path) {
      if (c[0] === 'M') [ax, ay, px, py] = [c[1], c[2], c[1], c[2]];
      else if (c[0] === 'L') line(c[1], c[2]);
      else if (c[0] === 'Q') {
        const [sx, sy] = [px, py];
        for (let k = 1; k <= CURVE_STEPS; k++) {
          const t = k / CURVE_STEPS;
          const u = 1 - t;
          line(u * u * sx + 2 * u * t * c[1] + t * t * c[3], u * u * sy + 2 * u * t * c[2] + t * t * c[4]);
        }
      }
    }
    for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, 0], [w, h], [0, h]]) put(x, y);
    return used;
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
    const { gl, dots, tips } = this;
    dots.forEach(([x, y, strength], i) => tips.set([x, y, (brushSize * 2 * strength) / MASK_SCALE], i * 3));

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskTarget);
    gl.viewport(0, 0, this.maskW, this.maskH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.dot.id);
    gl.uniform2f(this.dot.at('view'), this.W, this.H);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tipBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, tips.subarray(0, dots.length * 3), gl.STREAM_DRAW);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.drawArrays(gl.POINTS, 0, dots.length);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** 圖還沒到的時候 map 是空的，那個字母先維持純色 */
  private picture(url: string): Picture {
    let p = this.pictures.get(url);
    if (!p) {
      p = { map: null, ratio: 1 };
      this.pictures.set(url, p);
      this.load(url, p).catch(() => this.pictures.delete(url)); // 失敗就下次再抓
    }
    return p;
  }

  private async load(url: string, p: Picture): Promise<void> {
    // 交給瀏覽器在背景解碼，才不會卡住畫面
    const image = await createImageBitmap(await (await fetch(url)).blob());
    if (this.disposed) return;
    const { gl } = this;
    const map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.smooth(gl.LINEAR_MIPMAP_LINEAR);
    p.ratio = image.width / image.height;
    p.map = map;
    image.close();
  }

  private smooth(min: number): void {
    const { gl } = this;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
}

/** 編譯好的著色器，以及查過就記住的參數位置 */
class Program {
  readonly id: WebGLProgram;
  private readonly places = new Map<string, WebGLUniformLocation | null>();

  constructor(private readonly gl: WebGL2RenderingContext, vertex: string, fragment: string, input: string) {
    this.id = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.id, shader);
    }
    gl.bindAttribLocation(this.id, 0, input);
    gl.linkProgram(this.id);
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.id) ?? '著色器編譯失敗');
  }

  at = (name: string): WebGLUniformLocation | null => {
    let place = this.places.get(name);
    if (place === undefined) {
      place = this.gl.getUniformLocation(this.id, name);
      this.places.set(name, place);
    }
    return place;
  };
}
