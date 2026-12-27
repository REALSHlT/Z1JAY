import { Component, ElementRef, afterRenderEffect, inject, viewChild } from '@angular/core';
import { CertModalService } from './cert-modal.service';

/**
 * 證書放大檢視。用原生 <dialog>：焦點鎖定、Esc 關閉、關閉後焦點還回原處都由瀏覽器處理。
 */
@Component({
  selector: 'app-cert-modal',
  standalone: true,
  templateUrl: './cert-modal.html',
  styleUrl: './cert-modal.scss',
})
export class CertModal {
  readonly modal = inject(CertModalService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterRenderEffect(() => {
      const el = this.dialog().nativeElement;
      const { open } = this.modal.state();
      if (open && !el.open) el.showModal();
      if (!open && el.open) el.close();
    });
  }
}
