import { AfterViewInit, Directive, ElementRef, OnDestroy, inject, input } from '@angular/core';
import { MotionService } from '../services/motion.service';

/** 走完整段路（剛碰到視窗底 → 剛離開視窗頂）的幾分之幾時算進場完成；整區一個螢幕高時約等於填滿畫面 */
const ARRIVED = 1 / 2.2;

/**
 * 進場場景 — 把「這一區捲進來多少」寫成 CSS 變數 --p：0 剛碰到視窗底，1 進場完成。
 *
 * 動畫本體全部寫在 CSS 裡（calc + var(--p)），JS 只負責量進度，所以往回捲時動畫天生會倒放。
 *
 * 用法：<section appScene=".piece">。--p 直接寫在選到的那幾個元素上，不寫在整區上
 * — 它不往下繼承（見 styles.scss），每一幀才不用把整區的樣式重算一次。
 * 沒寫到的時候是 1，也就是動畫完成後的樣子；萬一 JS 沒跑，版面停在可讀的狀態。
 */
@Directive({
  selector: '[appScene]',
  standalone: true,
})
export class ScrollSceneDirective implements AfterViewInit, OnDestroy {
  /** 會動的元素（選擇器） */
  readonly appScene = input.required<string>();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly motion = inject(MotionService);

  private off?: () => void;
  private written = 1;
  private next = 1;

  ngAfterViewInit(): void {
    if (this.motion.reduced) return;

    const hook = {
      read: (vh: number) => {
        const r = this.el.getBoundingClientRect();
        const p = (vh - r.top) / (vh + r.height) / ARRIVED;
        // 量化到 1/250 再比對，靜止時完全不寫 style
        this.next = Math.round(Math.max(0, Math.min(1, p)) * 250) / 250;
      },
      write: () => {
        if (this.next === this.written) return;
        this.written = this.next;
        this.el.querySelectorAll<HTMLElement>(this.appScene())
          .forEach((part) => part.style.setProperty('--p', String(this.next)));
      },
    };

    // 先同步算一次，才不會先閃「動畫終點」再跳回實際進度
    hook.read(window.innerHeight);
    hook.write();

    this.off = this.motion.addScene(hook);
  }

  ngOnDestroy(): void {
    this.off?.();
  }
}
