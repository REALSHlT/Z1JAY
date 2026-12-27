import { Component, ElementRef, NgZone, OnDestroy, OnInit, computed, inject, input, viewChild } from '@angular/core';
import { IMAGES } from '../../data/images';
import { Img } from './img';

/**
 * 作品縮圖：平常是灰階上色的雙色版，滑鼠停上去，原色從游標的位置擴散開來。
 * 觸控裝置沒有「停上去」，改成捲到畫面中間那一帶時自動還原。
 *
 * 上色用 app.html 裡的 SVG 濾鏡 #duo，樣式在 styles.scss 的 .shot。
 * 說明文字放在標籤中間：<app-shot name="…" alt="…"><figcaption>…</figcaption></app-shot>
 */
@Component({
  selector: 'app-shot',
  standalone: true,
  imports: [Img],
  host: { class: 'shot' },
  template: `
    <figure>
      <div #frame class="shot-frame" [style.aspect-ratio]="aspect()">
        <app-img [name]="name()" [alt]="alt()" [sizes]="sizes()" imgClass="shot-duo" />
        <app-img [name]="name()" alt="" [sizes]="sizes()" imgClass="shot-raw" />
      </div>
      <ng-content />
    </figure>
  `,
})
export class Shot implements OnInit, OnDestroy {
  readonly name = input.required<string>();
  readonly alt = input.required<string>();
  readonly sizes = input('100vw');
  /** 畫框的寬高比；不給就用原圖的比例 */
  readonly ratio = input<number>();

  readonly aspect = computed(() => {
    const image = IMAGES[this.name()];
    return this.ratio() ?? (image ? image.w / image.h : 16 / 9);
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');
  private readonly zone = inject(NgZone);
  private readonly cleanup = new AbortController();
  private observer?: IntersectionObserver;

  ngOnInit(): void {
    this.zone.runOutsideAngular(() => {
      if (matchMedia('(hover: hover)').matches) {
        const { signal } = this.cleanup;
        const toggle = (on: boolean) => (e: PointerEvent) => {
          const r = this.frame().nativeElement.getBoundingClientRect();
          this.host.style.setProperty('--x', `${e.clientX - r.left}px`);
          this.host.style.setProperty('--y', `${e.clientY - r.top}px`);
          this.host.classList.toggle('on', on);
        };
        this.host.addEventListener('pointerenter', toggle(true), { signal });
        this.host.addEventListener('pointerleave', toggle(false), { signal });
        return;
      }

      this.observer = new IntersectionObserver(
        ([e]) => this.host.classList.toggle('on', e.isIntersecting),
        { rootMargin: '-15% -35%' },
      );
      this.observer.observe(this.host);
    });
  }

  ngOnDestroy(): void {
    this.cleanup.abort();
    this.observer?.disconnect();
  }
}
