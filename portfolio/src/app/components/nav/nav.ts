import { AfterViewInit, Component, NgZone, OnDestroy, inject, signal } from '@angular/core';
import { NAV_LINKS } from '../../data/config';

/** 首屏舞台剩下不到這個比例時，最後一段文案（AI 做進流程）正好浮現，頂欄也在這時滑進來 */
const LAST_SCENE = .3;

@Component({
  selector: 'app-nav',
  standalone: true,
  templateUrl: './nav.html',
  styleUrl: './nav.scss',
})
export class Nav implements AfterViewInit, OnDestroy {
  private readonly zone = inject(NgZone);

  readonly links = NAV_LINKS;

  /** 減少動態模式的首屏不釘住、也沒有動畫，頂欄從頭到尾都在 */
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** 首屏動畫還沒演到最後一段 — 頂欄先收起來，畫面只留大字 */
  readonly away = signal(!this.still);
  /** 要不要毛玻璃。只有減少動態模式停在最頂端時不用，那裡頂欄後面是空的 */
  readonly over = signal(!this.still);
  /** 頂欄底下是黑底區塊（標了 data-dark 的）— 改用深色玻璃、白字 */
  readonly dark = signal(false);
  readonly active = signal<string>('hero');

  private observer?: IntersectionObserver;
  private teardown?: () => void;

  ngAfterViewInit(): void {
    // ── 目前在哪一區 ──
    // 用 IntersectionObserver 而不是捲動事件：rootMargin 夾出畫面中央一條窄帶，
    // 同一時間只有一個區塊會命中，不需要自己算距離。
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) this.active.set(e.target.id);
        }
      },
      { rootMargin: '-45% 0px -50% 0px', threshold: 0 },
    );
    for (const id of ['hero', ...NAV_LINKS.map((l) => l.id)]) {
      const el = document.getElementById(id);
      if (el) this.observer.observe(el);
    }

    // ── 頂欄的收放與底色 ──
    // 監聽掛在 Angular 區域外；signal 用 Object.is 去重，
    // 所以只有 true↔false 真的改變時才會觸發一次變更偵測。
    this.zone.runOutsideAngular(() => {
      const hero = document.getElementById('hero');
      const darkZones = [...document.querySelectorAll('[data-dark]')];
      const onScroll = () => {
        if (this.still) {
          const over = window.scrollY > 8;
          if (over !== this.over()) this.zone.run(() => this.over.set(over));
        } else if (hero) {
          const { bottom, height } = hero.getBoundingClientRect();
          const away = bottom > height * LAST_SCENE;
          if (away !== this.away()) this.zone.run(() => this.away.set(away));
        }

        // 以頂欄的中線為準
        const dark = darkZones.some((el) => {
          const r = el.getBoundingClientRect();
          return r.top <= 32 && r.bottom > 32;
        });
        if (dark !== this.dark()) this.zone.run(() => this.dark.set(dark));
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
      this.teardown = () => window.removeEventListener('scroll', onScroll);
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.teardown?.();
  }
}
