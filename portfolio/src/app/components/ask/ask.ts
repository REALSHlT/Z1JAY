import {
  AfterViewInit, Component, ElementRef, OnDestroy, afterRenderEffect, computed, inject, signal, viewChild,
} from '@angular/core';
import { ASSISTANT } from '../../data/config';
import { AssistantService } from '../../services/assistant.service';
import { MotionService } from '../../services/motion.service';

/** 右下角已經有按鈕的區塊 */
const BUSY = ['hero', 'products', 'contact'];

/**
 * 問 AI 關於我：右下角的按鈕，和它打開的問答面板。
 *
 * 有些區塊的右下角已經有自己的按鈕（BUSY），捲到那裡時這顆會收走，才不會蓋住。
 * 面板是原生 <dialog>：焦點鎖定、Esc 關閉、關閉後焦點還回原處都由瀏覽器處理。
 */
@Component({
  selector: 'app-ask',
  standalone: true,
  templateUrl: './ask.html',
  styleUrl: './ask.scss',
})
export class Ask implements AfterViewInit, OnDestroy {
  readonly ai = inject(AssistantService);
  private readonly motion = inject(MotionService);
  readonly copy = ASSISTANT;

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly log = viewChild.required<ElementRef<HTMLElement>>('log');
  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('input');

  /** BUSY 裡面，現在佔著畫面下緣（按鈕的位置）的 */
  private readonly covered = signal<ReadonlySet<string>>(new Set(['hero']));
  readonly shown = computed(() => this.covered().size === 0);
  /** 還沒問過的範例 */
  readonly samples = computed(() => {
    const asked = new Set(this.ai.turns().map((t) => t.question));
    return ASSISTANT.samples.filter((s) => !asked.has(s));
  });

  private observer?: IntersectionObserver;

  constructor() {
    afterRenderEffect(() => {
      const el = this.dialog().nativeElement;
      const open = this.ai.open();
      if (open && !el.open) {
        el.showModal();
        // 觸控裝置一聚焦輸入框就會跳出鍵盤，蓋住範例問題
        if (matchMedia('(hover: hover)').matches) this.input().nativeElement.focus();
      }
      if (!open && el.open) el.close();
    });
    // 新的一題捲到最上面，答案再長也是從頭開始讀
    afterRenderEffect(() => {
      if (!this.ai.turns().length) return;
      const log = this.log().nativeElement;
      const last = [...log.querySelectorAll('h3')].at(-1);
      if (last) log.scrollTo({ top: last.offsetTop, behavior: this.motion.reduced ? 'auto' : 'smooth' });
    });
  }

  ngAfterViewInit(): void {
    // 區塊佔到畫面上半就算在那一區
    this.observer = new IntersectionObserver((entries) => {
      const next = new Set(this.covered());
      for (const e of entries) {
        if (e.isIntersecting) next.add(e.target.id); else next.delete(e.target.id);
      }
      this.covered.set(next);
    }, { rootMargin: '-70% 0px -40px 0px' }); // 下緣留 40px：只碰到邊、還沒蓋到內容時不收
    for (const id of BUSY) {
      const el = document.getElementById(id);
      if (el) this.observer.observe(el);
    }
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  async send(question: string): Promise<void> {
    const input = this.input().nativeElement;
    const text = question.trim();
    if (!text || this.ai.busy()) return;
    input.value = '';
    const ok = await this.ai.ask(text);
    // 沒問成功就把題目放回去，不用重打；等的時候已經在打下一題就不蓋掉
    if (!ok && !input.value) input.value = text;
  }

  submit(e: Event): void {
    e.preventDefault();
    void this.send(this.input().nativeElement.value);
  }

  /** 滾輪只捲問答內容，不往後面的頁面傳 */
  wheel(e: WheelEvent): void {
    const log = this.log().nativeElement;
    if (!log.contains(e.target as Node) || log.scrollHeight <= log.clientHeight) e.preventDefault();
  }
}
