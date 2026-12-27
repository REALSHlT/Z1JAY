import { AfterViewInit, Component, NgZone, OnDestroy, inject, signal } from '@angular/core';
import { NAV_LINKS } from '../../data/config';

@Component({
  selector: 'app-nav',
  standalone: true,
  templateUrl: './nav.html',
  styleUrl: './nav.scss',
})
export class Nav implements AfterViewInit, OnDestroy {
  private readonly zone = inject(NgZone);

  readonly links = NAV_LINKS;

  /** 頂欄底下是一般內容（不是首屏大字）— 要加毛玻璃才讀得清楚 */
  readonly over = signal(false);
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

    // ── 頂欄毛玻璃 ──
    // 大字舞台釘住時字母都在頂欄下方，不用墊；舞台開始往上捲走（或根本沒釘住）才需要。
    // 監聽掛在 Angular 區域外；signal 用 Object.is 去重，
    // 所以只有 true↔false 真的改變時才會觸發一次變更偵測。
    this.zone.runOutsideAngular(() => {
      const hero = document.getElementById('hero');
      const pinned = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      const darkZones = [...document.querySelectorAll('[data-dark]')];
      const onScroll = () => {
        const next = pinned && hero
          ? hero.getBoundingClientRect().bottom < window.innerHeight - 8
          : window.scrollY > 8;
        if (next !== this.over()) this.zone.run(() => this.over.set(next));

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
