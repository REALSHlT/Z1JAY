import {
  AfterViewInit, Component, ElementRef, NgZone, OnDestroy, inject, signal, viewChild, viewChildren,
} from '@angular/core';
import { CAREER, Proof } from '../../data/config';
import { fallbackFor } from '../../data/images';
import { MotionService, SceneHook } from '../../services/motion.service';
import { CertModalService } from '../cert-modal/cert-modal.service';

/** 數字的高度（em，Anybody 900） */
const CAP = .688;
/** 區塊剛貼齊畫面頂端時，第一年的份額已經走了多少（0–1）；從導覽列跳過來要看到第一年是開的 */
const HEAD_START = .6;
/** 兩年之間的交接佔一年份額的多少，其餘時間停著讓人看 */
const HANDOVER = .5;
/** 頂欄的高度再留一點空隙，展開的年份不會跑到它下面 */
const NAV = 76;
/**
 * 年份的字級一次跳幾 %。每個不同的字級與字寬，瀏覽器都要重造一份字體，任意小數會讓每一幀都很慢；
 * 分成固定幾級之後造過就能重複用，差的那一點點高度用縮放補。
 */
const SIZE_STEP = .06;
/** 每一幀往目標靠近的速度（毫秒） */
const EASE_MS = 110;
/** 指著某一年時，捲動多少像素就放開它 */
const LET_GO = 48;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * 經歷。五個年份疊成一面，每個都一樣寬，只有高度會變：捲到哪一年，那一年就拉高、
 * 內容展開，其他的壓扁。高度靠字級、寬度靠可變字型的字寬補回來，筆畫不會被拉變形。
 *
 * 不釘住畫面。展開量的總和固定是 1，所以整疊的高度不變，後面的內容不會跟著跳；
 * 每捲過大約一列的高度就換一年，所以展開的那一年幾乎停在畫面同一個位置。
 *
 * CSS 的預設值是全部展開，JS 沒跑或減少動態時就停在那裡。
 */
@Component({
  selector: 'app-experience',
  standalone: true,
  templateUrl: './experience.html',
  styleUrl: './experience.scss',
})
export class Experience implements AfterViewInit, OnDestroy, SceneHook {
  private readonly zone = inject(NgZone);
  private readonly motion = inject(MotionService);
  private readonly modal = inject(CertModalService);

  readonly copy = CAREER;

  /** 捲動帶到的那一年，與手動指到的那一年（-1 是沒有） */
  private readonly scrolled = signal(0);
  private readonly picked = signal(-1);
  /** 指到的當下捲到哪裡；捲開超過 LET_GO 就交還給捲動。用鍵盤移過去的不會放掉 */
  private pickedAt = NaN;

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly rows = viewChildren<ElementRef<HTMLElement>>('row');
  private readonly nums = viewChildren<ElementRef<HTMLElement>>('num');
  private readonly digits = viewChildren<ElementRef<HTMLElement>>('digit');
  private readonly mores = viewChildren<ElementRef<HTMLElement>>('more');
  private readonly inners = viewChildren<ElementRef<HTMLElement>>('inner');
  private readonly heads = viewChildren<ElementRef<HTMLElement>>('head');

  private readonly cleanup = new AbortController();
  private observer?: ResizeObserver;
  private removeScene?: () => void;

  /** 每一年在最窄與最寬時，墨水的左緣與寬度（em） */
  private ink: { left: [number, number]; wide: [number, number] }[] = [];
  /** 量好的尺寸（px） */
  private size?: { width: number; low: number; high: number; closed: number[]; open: number[]; share: number; total: number };

  private top = 0;
  private near = false;
  private stale = false;
  private lastFrame = 0;
  private drawn = '';

  /** 每一年目前展開多少（0–1），總和是 1 */
  private readonly open: number[] = CAREER.years.map((_, i) => (i ? 0 : 1));

  current(): number {
    return this.picked() >= 0 ? this.picked() : this.scrolled();
  }

  ngAfterViewInit(): void {
    if (this.motion.reduced) return;
    this.zone.runOutsideAngular(() => {
      const { signal: until } = this.cleanup;
      const el = this.list().nativeElement;
      const at = (e: Event) => this.rows().findIndex((r) => r.nativeElement.contains(e.target as Node));
      if (matchMedia('(hover: hover)').matches) {
        el.addEventListener('pointermove', (e) => this.pick(at(e)), { signal: until });
        el.addEventListener('pointerleave', () => this.pick(-1), { signal: until });
      }
      el.addEventListener('click', (e) => this.pick(at(e)), { signal: until });

      const start = () => {
        if (until.aborted) return;
        this.measureInk();
        // 只記下「該重量了」，到下一幀才量：在這裡改高度會讓瀏覽器報 ResizeObserver loop
        this.observer = new ResizeObserver(() => { this.stale = true; });
        this.observer.observe(el);
        for (const inner of this.inners()) this.observer.observe(inner.nativeElement);
        this.removeScene = this.motion.addScene(this);
      };
      document.fonts.load('900 100px Anybody', '0123456789').then(start, start);
    });
  }

  ngOnDestroy(): void {
    this.cleanup.abort();
    this.observer?.disconnect();
    this.removeScene?.();
  }

  pick(i: number, byKeyboard = false): void {
    this.pickedAt = byKeyboard ? NaN : this.top;
    if (i !== this.picked()) this.picked.set(i);
  }

  show(proof: Proof): void {
    this.modal.open(fallbackFor(proof.image), proof.alt);
  }

  read(vh: number): void {
    const r = this.section().nativeElement.getBoundingClientRect();
    this.top = r.top;
    this.near = r.top < vh && r.bottom > 0;
    if (this.near && Math.abs(this.top - this.pickedAt) > LET_GO) this.pick(-1);
  }

  write(): void {
    if (this.stale) this.measure();
    if (!this.near || !this.size) return;
    const now = performance.now();
    const step = 1 - Math.exp(-Math.min(now - this.lastFrame, 100) / EASE_MS);
    this.lastFrame = now;
    this.draw(step);
  }

  private measureInk(): void {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const at = (stretch: string, text: string) => {
      ctx.font = `900 ${stretch} 1000px Anybody, sans-serif`;
      const m = ctx.measureText(text);
      return { left: -m.actualBoundingBoxLeft / 1000, wide: (m.actualBoundingBoxRight + m.actualBoundingBoxLeft) / 1000 };
    };
    this.ink = CAREER.years.map(({ year }) => {
      const a = at('ultra-condensed', year);
      const b = at('extra-expanded', year);
      return { left: [a.left, b.left], wide: [a.wide, b.wide] };
    });
  }

  private measure(): void {
    this.stale = false;
    const cell = this.nums()[0].nativeElement.parentElement!;
    const row = getComputedStyle(this.rows()[0].nativeElement);
    const gap = parseFloat(row.paddingBottom);
    /** 手機是數字在上、文字在下，寬螢幕是左右並排 */
    const stacked = row.gridTemplateColumns.split(' ').length === 1;
    const between = stacked ? parseFloat(row.rowGap) : 0;

    const width = cell.clientWidth;
    // 最扁與最高：剛好用到字型最寬與最窄的極限
    const low = CAP * width / Math.max(...this.ink.map((k) => k.wide[1]));
    const high = CAP * width / Math.max(...this.ink.map((k) => k.wide[0]));
    const fit = (num: number, text: number) => gap + (stacked ? num + between + text : Math.max(num, text));
    const closed = this.heads().map((h) => fit(low, h.nativeElement.offsetHeight));
    const open = this.inners().map((t) => fit(high, t.nativeElement.offsetHeight));
    const sum = closed.reduce((a, b) => a + b);
    const total = Math.max(...open.map((o, i) => sum - closed[i] + o));

    // 捲多少像素換一年。剛好等於一列收合的高度時，展開的那一年會停在原地不動；
    // 再慢一點可以多看一會兒，代價是它會慢慢往上移 — 慢到最後一年剛好還在頂欄下面為止
    const n = closed.length;
    const above = this.list().nativeElement.offsetTop - this.section().nativeElement.offsetTop;
    const share = (sum - sum / n + Math.max(above - NAV, 0)) / (n - HEAD_START - HANDOVER / 2);

    this.size = { width, low, high, closed, open, share, total };
    // 每一年展開後的高度不完全一樣，整疊固定用最高的那個，下面的內容才不會跟著動
    this.list().nativeElement.style.height = `${total.toFixed(1)}px`;
    this.drawn = '';
    this.draw(0);
  }

  private draw(step: number): void {
    const { width, low, high, closed, open, share, total } = this.size!;
    const n = this.open.length;

    // 捲過的距離換算成走到第幾年
    const at = HEAD_START - this.top / share;
    const past = (i: number) => {
      if (i <= 0) return 1;
      if (i >= n) return 0;
      const t = clamp((at - i) / HANDOVER + .5);
      return t * t * (3 - 2 * t);
    };
    const scrolled = clamp(Math.floor(at), 0, n - 1);
    if (scrolled !== this.scrolled()) this.scrolled.set(scrolled);

    const picked = this.picked();
    for (let i = 0; i < n; i++) {
      const target = picked < 0 ? past(i) - past(i + 1) : +(i === picked);
      const next = lerp(this.open[i], target, step);
      this.open[i] = Math.abs(next - target) < .0005 ? target : next;
    }

    const state = this.open.map((v) => v.toFixed(4)).join();
    if (state === this.drawn) return;
    this.drawn = state;

    const range = Math.log(high / low);
    const levels = Math.ceil(range / SIZE_STEP);
    let used = 0;
    for (let i = 0; i < n; i++) {
      const o = this.open[i];
      const { left, wide } = this.ink[i];
      const tall = lerp(low, high, o);
      const level = Math.round((Math.log(tall / low) / range) * levels);
      const font = (low * Math.exp((range * level) / levels)) / CAP;
      // 字級決定高度，再反推要多寬的字才會剛好滿欄
      const span = wide[1] - wide[0];
      const s = span > .1 ? clamp((width / font - wide[0]) / span) : 0;
      const num = this.nums()[i].nativeElement.style;
      num.fontSize = `${font.toFixed(2)}px`;
      num.fontStretch = `${(50 + s * 100).toFixed(2)}%`;
      num.height = `${tall.toFixed(2)}px`;
      num.transform = `scaleY(${(tall / (font * CAP)).toFixed(4)})`;
      num.marginLeft = `${(-lerp(left[0], left[1], s)).toFixed(4)}em`;
      const height = lerp(closed[i], open[i], o);
      used += height;
      this.rows()[i].nativeElement.style.height = `${height.toFixed(2)}px`;
      this.mores()[i].nativeElement.style.opacity = o.toFixed(3);
      this.digits()[i].nativeElement.style.setProperty('--o', o.toFixed(3));
    }
    // 用不到的高度不要空在證照上面
    this.section().nativeElement.style.setProperty('--slack', `${(used - total).toFixed(1)}px`);
  }
}
