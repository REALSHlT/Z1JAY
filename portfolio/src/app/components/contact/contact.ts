import {
  AfterViewInit, Component, ElementRef, NgZone, OnDestroy, inject, signal, viewChild, viewChildren,
} from '@angular/core';
import { CONTACT, LINKS } from '../../data/config';
import { MotionService, SceneHook } from '../../services/motion.service';
import { BASE_WIDTHS, LETTERS, clamp, lerp, smoothstep, svgPath } from '../hero/letters';

/** 滑鼠停多久沒動，字母就自己輪流長高 */
const IDLE_MS = 2600;
/** 沒被碰到的字母有多高（全高的比例） */
const REST = .6;
/** 剛捲進來時壓扁的高度 */
const FLAT = .14;
/** 游標附近的字母最多變寬幾倍 */
const WIDEN = 1.1;
/** 每一幀往目標靠近的速度（毫秒） */
const EASE_MS = 160;

/**
 * 聯絡：首屏那五個大字回到最後一個畫面，這次從底邊往上長。
 *
 * 捲進來時從扁扁的一條依序長高，畫面釘住的那段路長完。
 * 之後滑鼠在哪個字母上面，那個字母就長到滑鼠的高度，旁邊的跟著讓。
 * 減少動態模式不釘住，直接畫五個一樣高的字。
 */
@Component({
  selector: 'app-contact',
  standalone: true,
  templateUrl: './contact.html',
  styleUrl: './contact.scss',
})
export class Contact implements AfterViewInit, OnDestroy, SceneHook {
  private readonly zone = inject(NgZone);
  private readonly motion = inject(MotionService);

  readonly copy = CONTACT;
  readonly mailto = LINKS.social.email;
  readonly mail = LINKS.social.email.replace('mailto:', '');
  readonly letters = LETTERS;
  readonly copied = signal(false);

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly board = viewChild.required<ElementRef<HTMLElement>>('board');
  private readonly paths = viewChildren<ElementRef<SVGPathElement>>('path');

  private readonly cleanup = new AbortController();
  private observer?: ResizeObserver;
  private removeScene?: () => void;
  private copiedTimer = 0;

  private W = 1;
  private H = 1;
  private boardTop = 0;
  private boardLeft = 0;
  private progress = 1;
  private near = false;

  /** 每個字母現在的寬（比例）與高（全高的比例） */
  private readonly widths = [...BASE_WIDTHS];
  private readonly heights = LETTERS.map(() => 1);
  /** 每個字母的左右邊緣（px），上一幀的值 */
  private readonly spans = LETTERS.map((): [number, number] => [0, 0]);
  private lastFrame = 0;
  private pointer = { x: 0, y: 0, at: -IDLE_MS };

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.section().nativeElement.addEventListener('pointermove', (e) => {
        this.pointer = { x: e.clientX, y: e.clientY, at: performance.now() };
      }, { passive: true, signal: this.cleanup.signal });

      this.observer = new ResizeObserver(() => {
        this.measure();
        this.draw();
      });
      this.observer.observe(this.board().nativeElement);
      this.measure();
      this.draw();
    });
    this.removeScene = this.motion.addScene(this);
  }

  ngOnDestroy(): void {
    this.cleanup.abort();
    this.observer?.disconnect();
    this.removeScene?.();
    clearTimeout(this.copiedTimer);
  }

  async copyMail(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.mail);
    } catch {
      return; // 瀏覽器不給寫剪貼簿，信箱就在上面，還是可以自己選取
    }
    this.copied.set(true);
    clearTimeout(this.copiedTimer);
    this.copiedTimer = window.setTimeout(() => this.copied.set(false), 2400);
  }

  // ── 每一幀（由 MotionService 呼叫）──────────────────────────────────────────

  read(vh: number): void {
    const s = this.section().nativeElement.getBoundingClientRect();
    this.near = s.top < vh && s.bottom > 0;
    if (!this.near) return;
    // 區塊頂端到畫面六成高的地方開始長，釘住的那段路走完時長好
    const from = vh * .6;
    this.progress = clamp((from - s.top) / (from + Math.max(0, s.height - vh)));
    const b = this.board().nativeElement.getBoundingClientRect();
    this.boardTop = b.top;
    this.boardLeft = b.left;
  }

  write(): void {
    if (!this.near) return;
    const now = performance.now();
    const step = 1 - Math.exp(-Math.min(now - this.lastFrame, 100) / EASE_MS);
    this.lastFrame = now;

    const idle = now - this.pointer.at > IDLE_MS;
    const x = this.pointer.x - this.boardLeft;
    /** 游標離底邊多高，字母就長多高 */
    const reach = clamp(1 - (this.pointer.y - this.boardTop) / this.H, .2, 1);

    for (let i = 0; i < LETTERS.length; i++) {
      const pull = idle
        ? .5 + .5 * Math.cos(now / 1100 - i * 1.15)
        : Math.exp(-((this.away(i, x) / (this.W * .09)) ** 2));
      // 一個接一個長起來
      const grown = lerp(FLAT, 1, smoothstep(0, 1, this.progress * 1.5 - i * .12));
      this.widths[i] = lerp(this.widths[i], BASE_WIDTHS[i] * (1 + pull * WIDEN * (idle ? .4 : 1)), step);
      this.heights[i] = lerp(this.heights[i], grown * lerp(REST, idle ? 1 : reach, pull), step);
    }
    this.draw();
  }

  /** 游標離第 i 個字母的左右邊緣多遠，在字母範圍裡就是 0 */
  private away(i: number, x: number): number {
    const [left, right] = this.spans[i];
    return Math.max(left - x, x - right, 0);
  }

  // ── 畫 ────────────────────────────────────────────────────────────────────

  private measure(): void {
    const { clientWidth, clientHeight } = this.board().nativeElement;
    this.W = clientWidth || 1;
    this.H = clientHeight || 1;
  }

  private draw(): void {
    const gap = this.W >= 700 ? 12 : 6;
    const unit = (this.W - gap * (LETTERS.length - 1)) / this.widths.reduce((a, b) => a + b);
    let x = 0;
    this.paths().forEach(({ nativeElement: el }, i) => {
      const w = this.widths[i] * unit;
      const h = Math.max(8, this.heights[i] * this.H);
      el.setAttribute('d', svgPath(LETTERS[i], [x, this.H - h, w, h]));
      this.spans[i] = [x, x + w];
      x += w + gap;
    });
  }
}
