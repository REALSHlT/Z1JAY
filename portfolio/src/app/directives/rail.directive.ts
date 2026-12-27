import { Directive, ElementRef, NgZone, OnDestroy, OnInit, inject, input, signal } from '@angular/core';
import { MotionService } from '../services/motion.service';

/** 拖超過這個距離（px）就算拖曳，放開時不觸發裡面的連結 */
const DRAG_SLOP = 6;
/** 慣性的初速上限（px／每 1/60 秒），約可再滑一個畫面；不設的話用力一甩會直接到底 */
const MAX_VELOCITY = 60;
/** 放手前停住超過這段時間（ms）就不給慣性 */
const STILL_AFTER = 80;
/** --q 的上下限，再遠就已經在畫面外了 */
const FAR = 2.4;

/**
 * 可以左右拖的長軌道：滑鼠抓著拖、放手有慣性；觸控走瀏覽器原生捲動；
 * 鍵盤聚焦在軌道上時用左右鍵。
 *
 * 給了 railDrift（選擇器）之後，捲到哪裡會寫成那個元素的 --rail（0 最左、1 最右），給背景大字做視差用。
 *
 * 給了 railStops（選擇器）之後，軌道上的每一項都是對齊點：
 * - 方向鍵一次走一項，toStop() 可以直接跳到某一項
 * - 每一項離中央幾格寫成 --q（左負右正，正中央是 0），寫在它的第一個子元素上，造型交給 CSS
 * - nearest 是目前最靠近中央的是第幾項；一開始停在 railStart
 *
 * 這兩個變數不往下繼承（見 styles.scss），所以要直接寫在用到它的元素上。
 */
@Directive({
  selector: '[appRail]',
  standalone: true,
  exportAs: 'rail',
  host: { class: 'rail', tabindex: '0', role: 'region' },
})
export class RailDirective implements OnInit, OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly motion = inject(MotionService);

  readonly railDrift = input('');
  readonly railStops = input('');
  readonly railStart = input(0);
  readonly nearest = signal(0);

  private readonly cleanup = new AbortController();
  private observer?: ResizeObserver;
  private stopGlide?: () => void;
  private drift?: HTMLElement | null;
  /** 每一項裡面會動的元素，以及這一項中央的位置（px，從軌道內容的最左邊起算） */
  private stops: { el: HTMLElement; at: number }[] = [];

  private held = false;
  private dragged = false;
  private startX = 0;
  private startLeft = 0;
  private lastX = 0;
  private lastTime = 0;
  /** px／每 1/60 秒 */
  private velocity = 0;

  ngOnInit(): void {
    this.nearest.set(this.railStart());
    this.zone.runOutsideAngular(() => {
      const { signal } = this.cleanup;
      const { el } = this;

      el.addEventListener('scroll', this.report, { passive: true, signal });
      this.observer = new ResizeObserver(this.measure);
      this.observer.observe(el);

      el.addEventListener('pointerdown', this.grab, { signal });
      window.addEventListener('pointermove', this.drag, { passive: true, signal });
      window.addEventListener('pointerup', this.release, { signal });
      window.addEventListener('pointercancel', this.release, { signal });
      // 連結和圖片預設可以被「拖出去」，會打斷我們的拖曳
      el.addEventListener('dragstart', (e) => e.preventDefault(), { signal });
      // 拖完放開也會產生 click；在 window 的捕獲階段擋掉，才早於其他監聽器
      window.addEventListener('click', this.swallowClick, { capture: true, signal });
      el.addEventListener('keydown', this.onKey, { signal });
    });
  }

  ngOnDestroy(): void {
    this.cleanup.abort();
    this.observer?.disconnect();
    this.stopGlide?.();
  }

  /** 把軌道捲到某個位置（px） */
  scrollTo(left: number): void {
    this.endGlide();
    this.el.scrollTo({ left, behavior: this.motion.reduced ? 'auto' : 'smooth' });
  }

  /** 捲到第 i 個對齊點 */
  toStop(i: number): void {
    const stop = this.stops[i];
    if (stop) this.scrollTo(stop.at - this.el.clientWidth / 2);
  }

  /** 開場與視窗縮放時重量對齊點，並讓原本在中央的那一項留在中央 */
  private measure = (): void => {
    if (this.railDrift()) this.drift = this.el.querySelector<HTMLElement>(this.railDrift());
    if (this.railStops()) {
      this.stops = [...this.el.querySelectorAll<HTMLElement>(this.railStops())].map((el) => ({
        el: (el.firstElementChild ?? el) as HTMLElement,
        at: el.offsetLeft + el.offsetWidth / 2,
      }));
      const stop = this.stops[this.nearest()];
      if (stop) this.el.scrollLeft = stop.at - this.el.clientWidth / 2;
    }
    this.report();
  };

  private report = (): void => {
    const { scrollLeft, scrollWidth, clientWidth } = this.el;
    const range = scrollWidth - clientWidth;
    this.drift?.style.setProperty('--rail', range > 0 ? (scrollLeft / range).toFixed(4) : '0');

    if (!this.stops.length) return;
    const pitch = this.stops.length > 1 ? this.stops[1].at - this.stops[0].at : clientWidth;
    let nearest = 0;
    let best = Infinity;
    this.stops.forEach(({ el, at }, i) => {
      const q = (at - scrollLeft - clientWidth / 2) / pitch;
      el.style.setProperty('--q', Math.max(-FAR, Math.min(FAR, q)).toFixed(4));
      if (Math.abs(q) < best) {
        best = Math.abs(q);
        nearest = i;
      }
    });
    if (nearest !== this.nearest()) this.zone.run(() => this.nearest.set(nearest));
  };

  private grab = (e: PointerEvent): void => {
    this.dragged = false;
    if (e.pointerType !== 'mouse' || e.button) return;
    this.endGlide();
    this.held = true;
    this.startX = this.lastX = e.clientX;
    this.startLeft = this.el.scrollLeft;
    this.lastTime = e.timeStamp;
    this.velocity = 0;
  };

  private drag = (e: PointerEvent): void => {
    if (!this.held) return;
    const moved = e.clientX - this.startX;
    if (!this.dragged && Math.abs(moved) > DRAG_SLOP) {
      this.dragged = true;
      this.el.classList.add('dragging');
    }
    this.el.scrollLeft = this.startLeft - moved;
    const frames = Math.max(e.timeStamp - this.lastTime, 1) / 16.7;
    this.velocity += ((e.clientX - this.lastX) / frames - this.velocity) * 0.5;
    this.lastX = e.clientX;
    this.lastTime = e.timeStamp;
  };

  private release = (e: PointerEvent): void => {
    if (!this.held) return;
    this.held = false;
    this.el.classList.remove('dragging');
    if (!this.dragged || this.motion.reduced || e.timeStamp - this.lastTime > STILL_AFTER) return;
    this.velocity = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, this.velocity));
    this.glide();
  };

  /** 放手後的慣性。掛進 MotionService 的迴圈，停下來就自己卸掉 */
  private glide(): void {
    let last = performance.now();
    this.stopGlide = this.motion.addScene({
      read: () => {},
      write: () => {
        const now = performance.now();
        const step = Math.min((now - last) / 16.7, 4);
        last = now;
        this.el.scrollLeft -= this.velocity * step;
        this.velocity *= Math.pow(0.94, step);
        if (Math.abs(this.velocity) < 0.3) this.endGlide();
      },
    });
  }

  private endGlide(): void {
    this.stopGlide?.();
    this.stopGlide = undefined;
  }

  private swallowClick = (e: MouseEvent): void => {
    if (!this.dragged) return;
    this.dragged = false;
    if (!this.el.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopPropagation();
  };

  private onKey = (e: KeyboardEvent): void => {
    const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    if (this.stops.length) this.toStop(this.nearest() + dir);
    else this.scrollTo(this.el.scrollLeft + dir * this.el.clientWidth * 0.5);
  };
}
