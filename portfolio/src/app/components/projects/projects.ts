import { Component, ElementRef, afterNextRender, inject, Injector, signal, viewChild } from '@angular/core';
import { ScrollSceneDirective } from '../../directives/scroll-scene.directive';
import { RailDirective } from '../../directives/rail.directive';
import { Shot } from '../shared/shot';
import { ANIMATION, EARLY_WORKS, EarlyWork, WallPiece } from '../../data/config';
import { IMAGES } from '../../data/images';

/** 左、上、寬，單位是展牆高度的 1%（styles 裡的 --u） */
type Spot = readonly [left: number, top: number, width: number];

type Placed<T> = T & {
  /** [寬版, 手機] 兩套位置，寫成 CSS 變數由樣式挑 */
  wide: Spot;
  narrow: Spot;
  sizes: string;
};

/** 展牆上每張圖的位置，順序與 ANIMATION.pieces 相同 */
const WALL: readonly (readonly [wide: Spot, narrow: Spot])[] = [
  [[66, 11, 88], [14, 0, 92]],
  [[84, 57, 70], [42, 49, 70]],
  [[162, 32, 80], [118, 14, 80]],
  [[170, 74, 40], [122, 60, 44]],
  [[252, 8, 60], [174, 58, 62]],
  [[250, 42, 96], [206, 4, 90]],
  [[354, 22, 92], [246, 56, 84]],
  [[456, 7, 42], [338, 0, 42]],
  [[518, 8, 88], [408, 6, 86]],
  [[622, 28, 60], [502, 0, 80]],
];

/** 早期作品接在展牆後面，左邊從 EARLY_FROM 起算；順序與 EARLY_WORKS 相同 */
const EARLY: readonly Spot[] = [
  [0, 6, 26], [34, 26, 26], [68, 4, 34], [74, 56, 30], [112, 22, 36],
  [156, 6, 46], [158, 48, 34], [200, 50, 46], [210, 12, 40], [258, 30, 48],
];
const EARLY_FROM = { wide: 756, narrow: 646 };
const EARLY_LENGTH = 318;

/** 牆的總長（寬版、手機），收起與展開早期作品時不同 */
const CLOSED = { wide: 748, narrow: 640 };
const OPEN = { wide: EARLY_FROM.wide + EARLY_LENGTH, narrow: EARLY_FROM.narrow + EARLY_LENGTH };

/** 裁切過的圖（畫框比原圖窄）實際會被放大到比畫框寬，要多抓一點解析度 */
function sizesFor(image: string, ratio: number | undefined, wide: number, narrow: number): string {
  const natural = IMAGES[image] ? IMAGES[image].w / IMAGES[image].h : 1;
  const zoom = ratio ? Math.max(1, natural / ratio) : 1;
  return `(min-width: 840px) ${Math.round(wide * zoom)}vh, ${Math.round(narrow * zoom * 1.07)}vw`;
}

/**
 * 3D 動畫：一面可以左右拖的展牆，圖片大小不一地散落，背後是一個巨大的「3D」。
 * 直向捲進來時，圖片依序從右邊滑到定位（往回捲會倒退）。
 */
@Component({
  selector: 'app-projects',
  standalone: true,
  imports: [ScrollSceneDirective, RailDirective, Shot],
  templateUrl: './projects.html',
  styleUrl: './projects.scss',
})
export class Projects {
  private readonly injector = inject(Injector);
  private readonly rail = viewChild.required(RailDirective);
  private readonly more = viewChild.required<ElementRef<HTMLElement>>('more');

  readonly copy = ANIMATION;
  readonly pieces: Placed<WallPiece>[] = ANIMATION.pieces.map((p, i) => {
    const [wide, narrow] = WALL[i];
    return { ...p, wide, narrow, sizes: sizesFor(p.image, p.ratio, wide[2], narrow[2]) };
  });
  readonly early: Placed<EarlyWork>[] = EARLY_WORKS.map((w, i) => {
    const [left, top, width] = EARLY[i];
    return {
      ...w,
      wide: [EARLY_FROM.wide + left, top, width],
      narrow: [EARLY_FROM.narrow + left, top, width],
      sizes: sizesFor(w.image, undefined, width, width),
    };
  });

  readonly showEarly = signal(false);
  readonly length = () => (this.showEarly() ? OPEN : CLOSED);

  toggleEarly(): void {
    this.showEarly.update((v) => !v);
    if (!this.showEarly()) return;
    // 等新的圖長出來、牆變長了才捲得過去
    afterNextRender(() => this.rail().scrollTo(this.more().nativeElement.offsetLeft - 48), { injector: this.injector });
  }
}
