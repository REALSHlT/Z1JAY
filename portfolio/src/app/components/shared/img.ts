import { Component, computed, input } from '@angular/core';
import { IMAGES, srcsetFor, fallbackFor } from '../../data/images';

/**
 * 響應式圖片。輸出 <picture> + avif/webp/jpg 三層後備，並自動帶上
 * width/height（避免版面位移 CLS）與 lazy loading。
 *
 * host 與 <picture> 都是 display:contents — 讓 <img> 直接參與父層排版，
 * 尺寸與裁切由 imgClass 指到的樣式決定。
 *
 * 用法：<app-img name="Order" alt="《Order》" sizes="(min-width:768px) 60vw, 100vw"
 *                imgClass="shot-gray" />
 */
@Component({
  selector: 'app-img',
  standalone: true,
  styles: [`
    :host, picture { display: contents; }
  `],
  template: `
    <picture>
      <source type="image/avif" [srcset]="avif()" [attr.sizes]="sizes()" />
      <source type="image/webp" [srcset]="webp()" [attr.sizes]="sizes()" />
      <img
        [src]="fallback()"
        [alt]="alt()"
        [attr.width]="dim().w"
        [attr.height]="dim().h"
        loading="lazy"
        decoding="async"
        [class]="imgClass()" />
    </picture>
  `,
})
export class Img {
  /** 檔名（不含副檔名），需存在於 data/images.ts 的清單中 */
  readonly name = input.required<string>();
  readonly alt = input.required<string>();
  /** CSS sizes 屬性 — 告訴瀏覽器這張圖在各斷點的顯示寬度，才挑得到對的檔案 */
  readonly sizes = input('100vw');
  readonly imgClass = input('');

  readonly avif = computed(() => srcsetFor(this.name(), 'avif'));
  readonly webp = computed(() => srcsetFor(this.name(), 'webp'));
  readonly fallback = computed(() => fallbackFor(this.name()));

  /**
   * data/images.ts 是手動維護的清單，跑完 `npm run images` 很容易忘了同步。
   * 漏掉時不要讓整個變更偵測炸掉（先前就發生過：未註冊的名稱讓 dim().w 拋錯，
   * 連帶把後面所有區塊都渲染不出來），改成印出明確警告並輸出無尺寸的圖。
   */
  readonly dim = computed(() => {
    const entry = IMAGES[this.name()];
    if (!entry) {
      console.warn(`[app-img] "${this.name()}" 不在 data/images.ts 的 IMAGES 清單中 — 跑 npm run images 後記得補上`);
      return { w: null, h: null };
    }
    return entry;
  });
}
