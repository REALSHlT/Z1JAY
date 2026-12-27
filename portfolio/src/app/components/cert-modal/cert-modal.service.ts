import { Injectable, signal } from '@angular/core';

export interface ModalState {
  open: boolean;
  src: string;
  alt: string;
}

@Injectable({ providedIn: 'root' })
export class CertModalService {
  readonly state = signal<ModalState>({ open: false, src: '', alt: '' });

  open(src: string, alt: string): void {
    this.state.set({ open: true, src, alt });
  }

  close(): void {
    this.state.update((s) => (s.open ? { ...s, open: false } : s));
  }
}
