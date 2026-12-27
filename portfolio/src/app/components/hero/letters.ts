/**
 * 首屏大字的「形」與「位置」— 純計算，不碰 DOM 也不碰 WebGL。
 *
 * 同一份字形同時給兩個繪製端用：
 *   - WebGL（letter-renderer.ts）：正常情況，字裡面能融開露出作品
 *   - SVG（hero.ts）：WebGL 還沒載好、不支援、或使用者要求減少動態時
 * 兩邊吃同一組數字，切換時才不會跳動。
 */

export type Letter = 'Z' | '1' | 'J' | 'A' | 'Y';
export const LETTERS: readonly Letter[] = ['Z', '1', 'J', 'A', 'Y'];

/** 各字母的自然寬度比例 */
export const BASE_WIDTHS: readonly number[] = [1.15, 0.72, 0.95, 1.1, 1.1];

/** 左上角 x、y，寬、高（px，y 向下） */
export type Rect = [x: number, y: number, w: number, h: number];

/** 一個字母在某一刻的樣子。turn 是換構圖途中的翻轉量：0 靜止、1 翻到一半 */
export type Pose = { rect: Rect; turn: number };

export type PathCommand =
  | ['M', number, number]
  | ['L', number, number]
  | ['Q', number, number, number, number]
  | ['Z'];

export const clamp = (v: number, min = 0, max = 1): number => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (from: number, to: number, v: number): number => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** 頂欄高度 + 一點空隙。頂欄在的時候，大字從這條線以下開始 */
const TOP = 72;

/**
 * 畫面尺寸。floor 是首屏標題的上緣（已含間隔）— 橫排的大字不能低過這條線。
 * bar：頂欄一開始就在（減少動態模式）。平常它到最後一個構圖才滑進來，前三個構圖可以用到畫面頂端
 */
export type Frame = { W: number; H: number; floor: number; bar: boolean };

/** 用左右分欄的寬版構圖。手機橫放很矮，也得用寬版；與 hero.scss 的 $wide 一致 */
export const isWide = ({ W, H }: Frame): boolean => W >= 840 || (W >= 600 && W > H);

// ── 字形 ─────────────────────────────────────────────────────────────────────

function polygon(...points: [number, number][]): PathCommand[] {
  return [
    ...points.map(([x, y], i): PathCommand => [i ? 'L' : 'M', x, y]),
    ['Z'],
  ];
}

/**
 * 可以任意拉寬拉高、筆畫粗細卻不會跟著變形的字母。
 * 座標原點在左下、y 向上。第一段是外框，之後每一段都是挖空。
 */
export function glyph(letter: Letter, w: number, h: number): PathCommand[] {
  /** 直筆畫與橫筆畫的粗細 */
  const stem = Math.min(w * 0.36, h * 1.1);
  const bar = Math.min(h * 0.235, w * 0.62);

  switch (letter) {
    case 'Z': {
      const d = w * 0.46;
      return polygon(
        [0, h], [w, h], [w, h - bar], [d, bar], [w, bar],
        [w, 0], [0, 0], [0, bar], [w - d, h - bar], [0, h - bar],
      );
    }
    case '1': {
      const left = w * 0.54 - stem / 2;
      const right = left + stem;
      const foot = bar * 0.72;
      return polygon(
        [0, 0], [w, 0], [w, foot], [right, foot], [right, h], [left + stem * 0.12, h],
        [0, h - bar * 1.05], [0, h - bar * 2], [left, h - bar * 1.45], [left, foot], [0, foot],
      );
    }
    case 'Y': {
      const fork = h * 0.4;
      const a = w / 2 - stem / 2;
      const b = w / 2 + stem / 2;
      return polygon(
        [0, h], [stem, h], [w / 2, fork + bar * 0.95], [w - stem, h], [w, h],
        [b, fork], [b, 0], [a, 0], [a, fork],
      );
    }
    case 'J': {
      const outer = Math.min(w * 0.5, h * 0.34);
      const hook = Math.min(stem, w * 0.34);
      const inner = Math.min(
        Math.max(2, outer - Math.min(stem, bar) * 0.9),
        (w - stem - hook) * 0.5,
      );
      const inside = w - stem;
      const serif = h - bar * 0.8;
      return [
        ['M', w * 0.2, h], ['L', w, h], ['L', w, outer],
        ['Q', w, 0, w - outer, 0], ['L', outer, 0],
        ['Q', 0, 0, 0, outer], ['L', 0, h * 0.4], ['L', hook, h * 0.4], ['L', hook, bar + inner],
        ['Q', hook, bar, hook + inner, bar], ['L', inside - inner, bar],
        ['Q', inside, bar, inside, bar + inner], ['L', inside, serif], ['L', w * 0.2, serif],
        ['Z'],
      ];
    }
    case 'A': {
      const outer = Math.min(w * 0.5, h * 0.42);
      const leg = Math.min(stem, w * 0.34);
      const crossBottom = h * 0.26;
      const crossTop = crossBottom + bar * 0.7;
      const top = h - bar;
      const shell: PathCommand[] = [
        ['M', 0, 0], ['L', 0, h - outer],
        ['Q', 0, h, outer, h], ['L', w - outer, h],
        ['Q', w, h, w, h - outer], ['L', w, 0], ['L', w - leg, 0],
        ['L', w - leg, crossBottom], ['L', leg, crossBottom], ['L', leg, 0],
        ['Z'],
      ];
      // 壓得太扁時中間的洞會消失，不畫
      if (top - crossTop <= 4) return shell;
      const inner = Math.min((w - 2 * leg) * 0.5, (top - crossTop) * 0.6);
      return [
        ...shell,
        ['M', leg, crossTop], ['L', w - leg, crossTop], ['L', w - leg, top - inner],
        ['Q', w - leg, top, w - leg - inner, top], ['L', leg + inner, top],
        ['Q', leg, top, leg, top - inner],
        ['Z'],
      ];
    }
  }
}

/** 轉成 SVG path（y 翻正、平移到定位），挖空靠 fill-rule: evenodd */
export function svgPath(letter: Letter, [x, y, w, h]: Rect): string {
  const px = (v: number) => (x + v).toFixed(1);
  const py = (v: number) => (y + h - v).toFixed(1);
  return glyph(letter, w, h)
    .map((c) => {
      if (c[0] === 'Z') return 'Z';
      if (c[0] === 'Q') return `Q${px(c[1])} ${py(c[2])} ${px(c[3])} ${py(c[4])}`;
      return `${c[0]}${px(c[1])} ${py(c[2])}`;
    })
    .join('');
}

// ── 構圖 ─────────────────────────────────────────────────────────────────────

/** 捲動依序經過的構圖數量 */
export const SCENES = 4;

/** 一排：寬度照比例分，剛好填滿 x0–x1 */
function row(x0: number, x1: number, y: number, h: number, gap: number, widths: readonly number[]): Rect[] {
  const unit = (x1 - x0 - gap * (widths.length - 1)) / widths.reduce((a, b) => a + b);
  let x = x0;
  return widths.map((v) => {
    const r: Rect = [x, y, v * unit, h];
    x += v * unit + gap;
    return r;
  });
}

/** 一疊：每個字壓成橫條往下堆，剛好填滿 y0–y1 */
function stack(x0: number, x1: number, y0: number, y1: number, gap: number, heights: readonly number[]): Rect[] {
  const unit = (y1 - y0 - gap * (heights.length - 1)) / heights.reduce((a, b) => a + b);
  let y = y0;
  return heights.map((v) => {
    const r: Rect = [x0, y, x1 - x0, v * unit];
    y += v * unit + gap;
    return r;
  });
}

/** 0 橫排、1 巨大的 Z、2 整疊壓扁、3 巨大的 A1 */
function compose(scene: number, frame: Frame, widths: readonly number[]): Rect[] {
  const { W, H, floor, bar } = frame;
  /** 左右留白，與 styles.scss 的 --gutter 一致 */
  const g = W >= 840 ? 48 : 16;
  /** 前三個構圖的上緣：頂欄不在時，上方留白和左右一樣 */
  const top = bar ? TOP : g;

  if (isWide(frame)) {
    switch (scene) {
      case 0:
        return row(g, W - g, top, Math.min(TOP + 8 + H * 0.66, floor) - top, 12, widths);
      case 1: {
        const s = (W - g - W * 0.57 - 36) / 4;
        const y = H - H * 0.27 - 40;
        return [
          [-W * 0.02, top, W * 0.54, H + 66 - top],
          ...[0, 1, 2, 3].map((i): Rect => [W * 0.57 + i * (s + 12), y, s, H * 0.27]),
        ];
      }
      case 2:
        return stack(W * 0.42, W + 60, top, H - 32, 12, [1.2, 0.8, 1.5, 0.75, 1.1]);
      default: {
        const s = W * 0.078;
        const small = (i: number): Rect => [g + i * (s + 12), H * 0.76, s, H * 0.18];
        const tall = H - TOP - 40;
        return [small(0), [W * 0.755, TOP, W * 0.215, tall], small(1), [W * 0.39, TOP, W * 0.345, tall], small(2)];
      }
    }
  }

  switch (scene) {
    case 0:
      return row(g, W - g, top, Math.min(TOP + H * (W >= 600 ? 0.68 : 0.56), floor) - top, 6, widths);
    case 1: {
      const s = (W - 2 * g - 18) / 4;
      const y = TOP + H * 0.43;
      return [
        [-12, top, W * 0.94, TOP + H * 0.41 - top],
        ...[0, 1, 2, 3].map((i): Rect => [g + i * (s + 6), y, s, H * 0.1]),
      ];
    }
    case 2:
      return stack(g, W + 20, top, TOP + H * 0.52, 7, [1.2, 0.8, 1.4, 0.8, 1.1]);
    default: {
      const s = (W - 2 * g - 12) / 3;
      const small = (i: number): Rect => [g + i * (s + 6), TOP + H * 0.44, s, H * 0.09];
      return [small(0), [W * 0.63, TOP, W * 0.33, H * 0.42], small(1), [g, TOP, W * 0.55, H * 0.42], small(2)];
    }
  }
}

/**
 * 捲動進度 → 五個字母的位置。progress 0–3，整數剛好停在一個構圖上，
 * 兩個整數之間是過場：前段停住讓人讀字，中段字母依序移動。
 */
export function poses(progress: number, frame: Frame, widths: readonly number[]): Pose[] {
  const from = Math.min(Math.floor(progress), SCENES - 1);
  const local = progress - from;
  const a = compose(from, frame, widths);
  const b = local === 0 ? a : compose(Math.min(from + 1, SCENES - 1), frame, widths);

  return a.map((start, i) => {
    const t = smoothstep(0.24 + i * 0.045, 0.66 + i * 0.045, local);
    const end = b[i];
    return {
      rect: [
        lerp(start[0], end[0], t),
        lerp(start[1], end[1], t),
        Math.max(8, lerp(start[2], end[2], t)),
        Math.max(8, lerp(start[3], end[3], t)),
      ],
      turn: Math.sin(Math.PI * t),
    };
  });
}
