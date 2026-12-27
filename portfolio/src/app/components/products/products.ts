import {
  AfterViewInit, Component, ElementRef, NgZone, OnDestroy, inject, signal, viewChild, viewChildren,
} from '@angular/core';
import { AI_PRODUCTS } from '../../data/config';
import { MotionService, SceneHook } from '../../services/motion.service';

/** 釘住的這段路：前 SPLIT 用來切開，之後把每一條輪流撐開 */
const SPLIT = .3;
/** 切線的斜度：上緣比下緣往右偏「高度 × 這個值」 */
const SLANT = .22;
/** 撐開的那一條，比別條多幾份寬 */
const GROW_WIDE = 3.4;
const GROW_NARROW = 8;
/** 大字的字級上限：滿版寬 ÷ 這個值，越小字越大、越擠 */
const WORD_EM = 5.7;
/** 有顏色的貼圖，平常顯示灰階版；其餘四張本來就是灰階，用同一張 */
const COLORED = new Set(['base', 'normal']);
/** 沒撐開的字母，伸縮量比最寬的那個少多少（0–1） */
const WORD_SPREAD = .85;
/**
 * 字寬一次跳幾 %。每個不同的字寬，瀏覽器都要重造一份字體，任意小數會讓每一幀都很慢；
 * 取整之後只有幾十種、造過就能重複用，差的那一點點用縮放補。
 */
const STRETCH_STEP = 4;
/** 每一幀往目標靠近的速度（毫秒） */
const EASE_MS = 110;
/** 指著某一條時，捲動多少進度就放開它 */
const LET_GO = .025;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * AI 產品。
 *
 * Snapbrify：一整片草地釘在畫面上，往下捲就從右邊斜切成六條，每條是同一塊草地的另一張貼圖。
 * 六層疊在同一個位置，只改 clip-path 的左緣，所以切線兩側的草一定對得上。
 * 裁切和標籤的位置直接寫在元素上，不透過 CSS 變數 — 透過變數的話，裡面每個子元素每一幀都要重算。
 * 下面的大字和長條用同一個焦點伸縮；字母的寬度由 fitWord 算，總寬永遠剛好滿版。
 *
 * CSS 的預設值是「已經切成六等份」，JS 沒跑時停在那裡。減少動態模式不釘住，
 * 選到哪一條就直接換成撐開的樣子。
 */
@Component({
  selector: 'app-products',
  standalone: true,
  templateUrl: './products.html',
  styleUrl: './products.scss',
})
export class Products implements AfterViewInit, OnDestroy, SceneHook {
  private readonly zone = inject(NgZone);
  private readonly motion = inject(MotionService);

  readonly copy = AI_PRODUCTS;
  readonly maps = AI_PRODUCTS.snapbrify.maps;
  readonly letters = [...AI_PRODUCTS.snapbrify.name];

  /** 離這一區剩一個螢幕時才開始下載貼圖 */
  private readonly seen = signal(false);

  /** 捲動帶到的那一條，與手動指到的那一條（-1 是沒有） */
  private readonly scrolled = signal(-1);
  readonly picked = signal(-1);
  /** 指到的當下捲到哪裡；捲開超過 LET_GO 就交還給捲動。用鍵盤選的不會放掉 */
  private pickedAt = NaN;
  /** 觸控裝置沒有滑鼠可以停，捲到哪條就讓哪條變回原色 */
  readonly touch = matchMedia('(hover: none)').matches;

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly word = viewChild.required<ElementRef<HTMLElement>>('word');
  private readonly layers = viewChildren<ElementRef<HTMLElement>>('layer');
  private readonly tags = viewChildren<ElementRef<HTMLElement>>('tag');
  private readonly glyphs = viewChildren<ElementRef<HTMLElement>>('glyph');

  private readonly cleanup = new AbortController();
  private observer?: ResizeObserver;
  private removeScene?: () => void;

  private width = 1;
  private height = 1;
  private wordWidth = 1;
  private viewport = 1;
  private progress = 1;
  private near = false;
  private lastFrame = 0;

  /** 每一條目前撐開多少（0–1） */
  private readonly open = this.maps.map(() => 0);
  /** 每個字母最窄時的寬度，與從最窄到最寬多出來的寬度（單位 em） */
  private narrow: number[] = [];
  private slope: number[] = [];

  /** 貼圖的網址（tools/bake-maps.mjs 產生）。寫相對路徑，部署在子目錄時才找得到 */
  image(id: string, kind: 'gray' | 'raw'): string {
    if (!this.seen()) return 'none';
    if (!COLORED.has(id)) kind = 'raw';
    const url = (ext: string) => `url("assets/images/maps/${id}-${kind}.${ext}") type("image/${ext}")`;
    return `image-set(${url('avif')}, ${url('webp')})`;
  }

  /** 現在撐開的是哪一條 */
  current(): number {
    return this.picked() >= 0 ? this.picked() : this.scrolled();
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      const { signal: until } = this.cleanup;
      const el = this.stage().nativeElement;
      if (!this.touch) {
        el.addEventListener('pointermove', (e) => this.pick(this.at(e)), { signal: until });
        el.addEventListener('pointerleave', () => this.pick(-1), { signal: until });
      }
      el.addEventListener('click', (e) => this.pick(this.at(e)), { signal: until });

      const io = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return;
        this.seen.set(true);
        io.disconnect();
      }, { rootMargin: '100% 0px' });
      io.observe(el);
      until.addEventListener('abort', () => io.disconnect());

      this.observer = new ResizeObserver(() => this.measure());
      this.observer.observe(el);
      this.measure();
      document.fonts?.load('900 100px Anybody', AI_PRODUCTS.snapbrify.name)
        .then(() => { if (!until.aborted) this.measureGlyphs(); }, () => {});
    });
    this.removeScene = this.motion.addScene(this);
  }

  ngOnDestroy(): void {
    this.cleanup.abort();
    this.observer?.disconnect();
    this.removeScene?.();
  }

  pick(i: number, byKeyboard = false): void {
    this.pickedAt = byKeyboard ? NaN : this.progress;
    if (i === this.picked()) return;
    this.picked.set(i);
    // 沒有動畫迴圈時，選了就直接畫出結果
    if (this.motion.reduced) this.draw(1);
  }

  read(vh: number): void {
    const r = this.track().nativeElement.getBoundingClientRect();
    this.near = r.top < vh && r.bottom > 0;
    if (!this.near) return;
    this.viewport = vh;
    const travel = r.height - vh;
    // 畫面太矮時不釘住，改用「從下緣進來到頂端離開」當進度
    this.progress = clamp(travel > vh * .2 ? -r.top / travel : (vh * .5 - r.top) / vh);
    if (Math.abs(this.progress - this.pickedAt) > LET_GO) this.pick(-1);
  }

  write(): void {
    if (!this.near) return;
    const now = performance.now();
    const step = 1 - Math.exp(-Math.min(now - this.lastFrame, 100) / EASE_MS);
    this.lastFrame = now;
    this.draw(step);
  }

  /** 游標在哪一條上：切線是斜的，先換算成同一個高度再比 */
  private at(e: MouseEvent): number {
    const r = this.stage().nativeElement.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const x = e.clientX - r.left - (.5 - y) * this.height * SLANT;
    let hit = 0;
    this.edges.forEach((edge, i) => { if (x >= edge) hit = i; });
    const layer = this.layers()[hit]?.nativeElement;
    // 原色從游標碰到的地方擴散；已經展開的那一條不動它，圓心才不會跟著滑鼠跑
    if (layer && hit !== this.picked()) {
      layer.style.setProperty('--x', `${e.clientX - r.left}px`);
      layer.style.setProperty('--y', `${e.clientY - r.top}px`);
    }
    return hit;
  }

  private measure(): void {
    const el = this.stage().nativeElement;
    this.width = el.clientWidth;
    this.height = el.clientHeight;
    this.viewport = innerHeight;
    const word = this.word().nativeElement;
    const pad = getComputedStyle(word);
    this.wordWidth = word.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
    if (this.motion.reduced) this.draw(1);
  }

  private measureGlyphs(): void {
    const els = this.glyphs().map((g) => g.nativeElement);
    const size = parseFloat(getComputedStyle(els[0]).fontSize);
    const at = (stretch: string) => {
      els.forEach((el) => { el.style.fontStretch = stretch; });
      return els.map((el) => el.getBoundingClientRect().width / size);
    };
    this.narrow = at('50%');
    this.slope = at('150%').map((w, i) => w - this.narrow[i]);
    this.drawn = '';
    if (this.motion.reduced) this.draw(1);
  }

  /** 每一條下緣左邊的位置（取切線的中點） */
  private readonly edges = this.maps.map(() => 0);
  /** 上一次畫的內容，一樣就不碰 DOM */
  private drawn = '';

  private draw(step: number): void {
    const n = this.maps.length;
    const split = this.motion.reduced ? 1 : clamp(this.progress / SPLIT);
    const tour = clamp((this.progress - SPLIT) / (1 - SPLIT));
    const scrolled = this.motion.reduced || split < .85 ? -1 : Math.min(n - 1, Math.floor(tour * n));
    if (scrolled !== this.scrolled()) this.scrolled.set(scrolled);

    const current = this.current();
    for (let i = 0; i < n; i++) {
      const next = lerp(this.open[i], i === current ? 1 : 0, step);
      this.open[i] = Math.abs(next - this.open[i]) < .0005 ? (i === current ? 1 : 0) : next;
    }

    const { width: W, height: H } = this;
    const slant = H * SLANT;
    const state = [W, H, this.wordWidth, this.narrow.length, split.toFixed(4), ...this.open.map((v) => v.toFixed(4))].join();
    if (state === this.drawn) return;
    this.drawn = state;

    // ── 長條 ──
    const narrow = W < 840;
    const grow = narrow ? GROW_NARROW : GROW_WIDE;
    // 切線是斜的，第一條的下緣會比較窄、最後一條比較寬。寬螢幕每條下面都有名字，
    // 往中間補一點讓下緣差不多寬；窄螢幕補了反而把中間幾條擠成細線
    const even = narrow ? 0 : slant;
    const parts = this.open.map((v) => 1 + v * grow);
    const total = parts.reduce((a, b) => a + b);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const rest = (sum / total) * W + even * (.5 - i / n);
      // 切線一條接一條從右邊進來
      const t = clamp((split - i * .09) / .55);
      const edge = i === 0 ? 0 : lerp(W + slant, rest, 1 - (1 - t) ** 3);
      this.edges[i] = edge;
      const wide = (parts[i] / total) * W - even / n;
      const upper = (edge + slant / 2).toFixed(1);
      const lower = (edge - slant / 2).toFixed(1);
      if (i) this.layers()[i].nativeElement.style.clipPath = `polygon(${upper}px 0, 100% 0, 100% 100%, ${lower}px 100%)`;
      const tag = this.tags()[i].nativeElement.style;
      tag.left = `max(0px, ${lower}px)`;
      tag.maxWidth = `${wide.toFixed(1)}px`;
      sum += parts[i];
    }

    this.fitWord(split);
  }

  /** 焦點附近的字母撐開、其他縮窄，總寬固定等於滿版 */
  private fitWord(split: number): void {
    if (!this.narrow.length) return;
    const n = this.letters.length;
    const m = this.maps.length;
    const min = this.narrow.reduce((a, b) => a + b);
    const max = min + this.slope.reduce((a, b) => a + b);
    const size = Math.min(this.wordWidth / WORD_EM, this.viewport * .25);
    // 還沒切開時字是縮窄的，跟著切線一起長到滿版
    const target = lerp(min, clamp(this.wordWidth / size, min, max), 1 - (1 - split) ** 2);

    // 每個字母對到長條上的位置，離撐開的那條越近越寬
    const pull = this.letters.map((_, l) => {
      const at = ((l + .5) / n) * m - .5;
      return this.open.reduce((v, o, i) => v + o * Math.exp(-((at - i) ** 2) / .9), 0);
    });
    const fill = (base: number) => pull.map((p) => clamp(base + p * WORD_SPREAD));
    let lo = -1;
    let hi = 1;
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) / 2;
      const w = fill(mid).reduce((a, s, l) => a + this.narrow[l] + this.slope[l] * s, 0);
      if (w < target) lo = mid; else hi = mid;
    }
    this.word().nativeElement.style.fontSize = `${size.toFixed(1)}px`;
    let want = 0;
    let laid = 0;
    fill(lo).forEach((s, l) => {
      const stretch = Math.round((s * 100) / STRETCH_STEP) * STRETCH_STEP;
      const exact = this.narrow[l] + this.slope[l] * s;
      const real = this.narrow[l] + (this.slope[l] * stretch) / 100;
      const { style } = this.glyphs()[l].nativeElement;
      style.fontStretch = `${50 + stretch}%`;
      style.transform = `translateX(${((want - laid) * size).toFixed(2)}px) scaleX(${(exact / real).toFixed(4)})`;
      want += exact;
      laid += real;
    });
  }
}
