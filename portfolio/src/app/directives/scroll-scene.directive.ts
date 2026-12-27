import { Directive, ElementRef, OnDestroy, OnInit, inject } from '@angular/core';
import { MotionService } from '../services/motion.service';

/**
 * 捲動場景 — 把「這個元素捲到哪裡了」寫成 CSS 變數 --p。
 * 0 是頂端剛碰到視窗底，1 是底端剛離開視窗頂。
 *
 * 動畫本體全部寫在 CSS 裡（calc + var(--p)），JS 只負責量進度，
 * 所以往回捲時動畫天生會倒放。CSS 變數會繼承，子孫元素都能各自解讀同一個進度。
 *
 * CSS 端一律寫 var(--p, 預設值)，預設值選「動畫完成後的自然狀態」——
 * 萬一 JS 沒跑，版面停在可讀的最終狀態而不是半途。
 */
@Directive({
  selector: '[appScene]',
  standalone: true,
})
export class ScrollSceneDirective implements OnInit, OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly motion = inject(MotionService);

  private off?: () => void;
  private written = -1;
  private next = 0;

  ngOnInit(): void {
    if (this.motion.reduced) return;

    const hook = {
      read: (vh: number) => {
        const r = this.el.getBoundingClientRect();
        const p = (vh - r.top) / (vh + r.height);
        // 量化到 1/500 再比對，靜止時完全不寫 style
        this.next = Math.round(Math.max(0, Math.min(1, p)) * 500) / 500;
      },
      write: () => {
        if (this.next === this.written) return;
        this.written = this.next;
        this.el.style.setProperty('--p', String(this.next));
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
