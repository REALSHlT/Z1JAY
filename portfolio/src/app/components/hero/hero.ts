import {
  AfterViewInit, Component, ElementRef, NgZone, OnDestroy, inject, signal, viewChild, viewChildren,
} from '@angular/core';
import { STAGE, LetterArt } from '../../data/config';
import { webpFor } from '../../data/images';
import { MotionService, SceneHook } from '../../services/motion.service';
import { Art, LetterRenderer } from './letter-renderer';
import { BASE_WIDTHS, Frame, LETTERS, SCENES, clamp, isWide, lerp, poses, svgPath } from './letters';

/** 玻璃片的位置：左、上、寬、高，都是畫面的比例 */
const PANES_WIDE = [[.075, .43, .27, .2], [.385, .54, .24, .2], [.68, .36, .25, .2]];
const PANES_NARROW = [[.07, .2, .4, .075], [.48, .335, .47, .075], [.13, .5, .4, .075]];

/** 滑鼠停多久沒動，字母就自己開始伸縮 */
const IDLE_MS = 2600;
/** 拖超過這個距離就算拖曳，放開時不觸發連結 */
const DRAG_SLOP = 6;

/** 大字底部與首屏標題的最小間隔（px） */
const TITLE_GAP = 24;

type Pane = { el: HTMLElement; dx: number; dy: number };

/**
 * 首屏：五個會伸縮的大字，往下捲換四種構圖，上面浮三片可以拖的毛玻璃。
 *
 * 捲動、伸縮、玻璃片與文案都在這裡算；字母交給 LetterRenderer（WebGL）畫，
 * 它還沒準備好或裝置不支援時，用 SVG 畫同樣的形狀，少的只有「字裡露出作品」。
 *
 * 減少動態模式（still）不註冊捲動場景、不啟動 WebGL：
 * 畫一次靜態的第一個構圖，其餘文案改成往下排。
 */
@Component({
  selector: 'app-hero',
  standalone: true,
  templateUrl: './hero.html',
  styleUrl: './hero.scss',
})
export class Hero implements AfterViewInit, OnDestroy, SceneHook {
  private readonly zone = inject(NgZone);
  private readonly motion = inject(MotionService);

  readonly copy = STAGE;
  readonly letters = LETTERS;
  readonly still = this.motion.reduced;
  /** WebGL 已經畫出第一幀，可以把 SVG 換掉 */
  readonly live = signal(false);

  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly board = viewChild.required<ElementRef<HTMLElement>>('board');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly flat = viewChildren<ElementRef<SVGPathElement>>('flat');
  private readonly says = viewChildren<ElementRef<HTMLElement>>('say');
  private readonly paneEls = viewChildren<ElementRef<HTMLElement>>('pane');

  private readonly hasHover = matchMedia('(hover: hover)').matches;
  private readonly cleanup = new AbortController();
  private observer?: ResizeObserver;
  private removeScene?: () => void;
  private renderer?: LetterRenderer;

  private frame: Frame = { W: 1, H: 1, floor: 1, bar: this.still };
  /** 舞台上緣相對視窗的位置，與可捲動的總距離 */
  private top = 0;
  private travel = 1;

  private readonly widths = [...BASE_WIDTHS];
  /** 每個字母的水平中心，上一幀的值 — 用來判斷誰離游標近 */
  private readonly centers = BASE_WIDTHS.map(() => 0);
  private readonly started = performance.now();
  private lastFrame = this.started;
  private pointerX = -1;
  private pointerAt = -IDLE_MS;

  private panes: Pane[] = [];
  private dragged = false;

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.panes = this.paneEls().map(({ nativeElement: el }) => ({ el, dx: 0, dy: 0 }));
      this.panes.forEach((pane, i) => this.bindPane(pane, i));
      this.bindPointer();

      this.measure();
      this.write();
      this.observer = new ResizeObserver(() => {
        this.measure();
        this.write();
      });
      this.observer.observe(this.board().nativeElement);
      this.observer.observe(this.says()[0].nativeElement); // 字體載好後標題高度會變

      if (this.still) return;
      this.removeScene = this.motion.addScene(this);
      this.bindContext();
      // 讓第一個畫面先出來，再準備 WebGL
      setTimeout(() => this.startRenderer());
    });
  }

  ngOnDestroy(): void {
    this.cleanup.abort();
    this.observer?.disconnect();
    this.removeScene?.();
    this.renderer?.dispose();
  }

  // ── 每一幀（由 MotionService 呼叫）──────────────────────────────────────────

  read(): void {
    const r = this.stage().nativeElement.getBoundingClientRect();
    this.top = r.top;
    this.travel = Math.max(1, r.height - this.frame.H);
  }

  write(): void {
    // 整個舞台都捲過去了，什麼都不用畫
    if (this.top + this.travel + this.frame.H <= 0) return;

    const progress = this.still ? 0 : clamp(-this.top / this.travel) * (SCENES - 1);
    const now = performance.now();
    const seconds = (now - this.started) / 1000;
    const idle = now - this.pointerAt > IDLE_MS;
    // 經過了幾個「60Hz 的一格」。速度依時間算，144Hz 螢幕才不會快轉；
    // 上限擋住切回分頁時累積的一大段空白
    const step = Math.min((now - this.lastFrame) / 16.7, 4);
    this.lastFrame = now;

    if (!this.still) this.stretch(idle, seconds, step);
    this.drawLetters(progress, seconds, step, idle);
    this.placePanes(progress);
    this.fadeCopy(progress);
  }

  /** 靠近游標的字母變寬；沒人碰的時候，寬度沿著一條慢慢來回的線走 */
  private stretch(idle: boolean, seconds: number, step: number): void {
    const ease = 1 - Math.pow(1 - .09, step);
    const x = idle ? this.wander(seconds) : this.pointerX;
    for (let i = 0; i < this.widths.length; i++) {
      const near = Math.exp(-(((this.centers[i] - x) / (this.frame.W * .17)) ** 2));
      const goal = BASE_WIDTHS[i] * (1 + near * (idle ? .55 : 1.25));
      this.widths[i] = lerp(this.widths[i], goal, ease);
    }
  }

  private wander(seconds: number): number {
    return this.frame.W * (.5 + .4 * Math.sin(seconds * .5));
  }

  private drawLetters(progress: number, seconds: number, step: number, idle: boolean): void {
    const pose = poses(progress, this.frame, this.widths);
    pose.forEach(({ rect: [x, , w] }, i) => (this.centers[i] = x + w / 2));

    if (this.renderer) {
      if (idle && progress < .4) {
        this.renderer.brush(this.wander(seconds), this.frame.H * (.4 + .16 * Math.sin(seconds * 1.1)));
      }
      // 離開第一個構圖後玻璃片就收走了，換上的整組作品也跟著退
      if (progress >= .5) this.renderer.stopFlood();
      this.renderer.render(pose, seconds, step, idle ? .009 : .013, isWide(this.frame) ? 150 : 90);
    }
    if (!this.live()) {
      this.flat().forEach((p, i) => p.nativeElement.setAttribute('d', svgPath(LETTERS[i], pose[i].rect)));
    }
  }

  /** 往下捲時整片往上滑出去。不能用淡出 — 半透明會讓後面銳利的字透出來 */
  private placePanes(progress: number): void {
    const { W, H } = this.frame;
    const gone = clamp((progress - .04) / .5);
    const layout = isWide(this.frame) ? PANES_WIDE : PANES_NARROW;
    this.panes.forEach(({ el, dx, dy }, i) => {
      el.style.visibility = gone < 1 ? 'visible' : 'hidden';
      if (gone >= 1) return;
      const [left, top, width, height] = layout[i];
      const w = width * W;
      const h = height * H;
      const x = clamp(left * W + dx, 0, W - w);
      const y = clamp(top * H + dy, this.still ? 64 : 0, H - h) - gone * H * (.95 + i * .08);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.transform = `translate(${x}px, ${y}px)`;
    });
  }

  private fadeCopy(progress: number): void {
    if (this.still) return;
    this.says().forEach(({ nativeElement: el }, i) => {
      const o = clamp(1.25 - Math.abs(progress - i) * 4.2);
      el.style.opacity = String(o);
      // 看不見的那幾段不能擋到點擊，裡面的按鈕也不能被 Tab 到
      el.style.pointerEvents = o > .5 ? '' : 'none';
      if (i === 0) el.style.visibility = o > .02 ? 'visible' : 'hidden';
    });
  }

  // ── 尺寸與 WebGL ───────────────────────────────────────────────────────────

  private measure(): void {
    const { clientWidth, clientHeight } = this.board().nativeElement;
    // 首屏標題貼著底部排，它的上緣就是大字能長到的最低點
    const title = this.says()[0].nativeElement.offsetTop;
    this.frame = { W: clientWidth || 1, H: clientHeight || 1, floor: title - TITLE_GAP, bar: this.still };
    this.renderer?.resize(this.frame.W, this.frame.H);
    this.read();
  }

  private startRenderer(): void {
    if (this.cleanup.signal.aborted) return;
    try {
      const css = getComputedStyle(document.documentElement);
      const color = (name: string) => css.getPropertyValue(name).trim().split(/\s+/).map((v) => +v / 255);
      const renderer = new LetterRenderer(this.canvas().nativeElement, {
        paper: color('--paper-rgb'), ink: color('--ink-rgb'), accent: color('--accent-rgb'),
      });
      renderer.resize(this.frame.W, this.frame.H);
      renderer.dress(this.artFor(this.copy.letters));
      this.renderer = renderer;
      this.write();
      this.setLive(true);

      // 其他三組圖只有滑鼠停在玻璃片上才看得到，觸控裝置不用先抓
      if (this.hasHover) {
        setTimeout(() => renderer.preload(this.copy.panes.map((p) => this.artFor(p.letters))), 1500);
      }
    } catch (e) {
      console.warn('[hero] WebGL 無法使用，大字改用 SVG 顯示', e);
    }
  }

  /** 顯示卡重置時退回 SVG，恢復後整個重建 */
  private bindContext(): void {
    const { signal } = this.cleanup;
    const canvas = this.canvas().nativeElement;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // 不擋的話瀏覽器不會恢復它
      this.renderer = undefined;
      this.setLive(false);
    }, { signal });
    canvas.addEventListener('webglcontextrestored', () => this.startRenderer(), { signal });
  }

  private setLive(on: boolean): void {
    this.zone.run(() => this.live.set(on));
  }

  private artFor(set: readonly LetterArt[]): Art[] {
    const width = isWide(this.frame) ? 1200 : 800;
    return set.map(({ image, focus }) => ({ url: webpFor(image, width), focus }));
  }

  // ── 指標互動 ───────────────────────────────────────────────────────────────

  private bindPointer(): void {
    const { signal } = this.cleanup;
    this.stage().nativeElement.addEventListener('pointermove', (e) => {
      this.pointerX = e.clientX;
      this.pointerAt = performance.now();
      // 舞台釘住時畫面就是視窗；開始往上捲走之後，要扣掉它移動的量
      this.renderer?.brush(e.clientX, e.clientY - Math.min(0, this.top + this.travel));
    }, { passive: true, signal });

    // 拖完放開也會產生 click。頁內連結由 MotionService 在 document 的捕獲階段接手，
    // 所以要更早一步，在 window 的捕獲階段就把它擋下來。
    window.addEventListener('click', (e) => {
      if (!this.dragged) return;
      this.dragged = false;
      e.preventDefault();
      e.stopPropagation();
    }, { capture: true, signal });
  }

  private bindPane(pane: Pane, index: number): void {
    const { el } = pane;
    const { signal } = this.cleanup;
    let held = false;
    let startX = 0;
    let startY = 0;
    let moved = 0;

    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      held = true;
      moved = 0;
      this.dragged = false;
      startX = e.clientX - pane.dx;
      startY = e.clientY - pane.dy;
      el.setPointerCapture(e.pointerId);
    }, { signal });
    el.addEventListener('pointermove', (e) => {
      if (!held) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      moved += Math.hypot(dx - pane.dx, dy - pane.dy);
      pane.dx = dx;
      pane.dy = dy;
      if (moved > DRAG_SLOP) this.dragged = true;
      if (this.still) this.placePanes(0);
    }, { signal });
    el.addEventListener('pointerup', () => (held = false), { signal });
    el.addEventListener('pointercancel', () => {
      // 瀏覽器接手去捲頁面了，不會有 click
      held = false;
      this.dragged = false;
    }, { signal });
    el.addEventListener('dragstart', (e) => e.preventDefault(), { signal });

    // 停在玻璃上：整組字換成這一類的作品
    const show = (x: number, y: number) => {
      this.renderer?.dress(this.artFor(this.copy.panes[index].letters));
      this.renderer?.startFlood(x, y);
    };
    const hide = () => this.renderer?.stopFlood();
    if (this.hasHover) {
      el.addEventListener('pointerenter', (e) => show(e.clientX, e.clientY), { signal });
      el.addEventListener('pointerleave', hide, { signal });
    }
    el.addEventListener('focus', () => {
      if (!el.matches(':focus-visible')) return;
      const r = el.getBoundingClientRect();
      show(r.left + r.width / 2, r.top + r.height / 2);
    }, { signal });
    el.addEventListener('blur', hide, { signal });
  }
}
