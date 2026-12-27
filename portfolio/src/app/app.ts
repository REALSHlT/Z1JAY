import { AfterViewInit, Component, OnDestroy, inject } from '@angular/core';
import { Nav } from './components/nav/nav';
import { Hero } from './components/hero/hero';
import { Projects } from './components/projects/projects';
import { Tools } from './components/tools/tools';
import { Products } from './components/products/products';
import { Experience } from './components/experience/experience';
import { Contact } from './components/contact/contact';
import { CertModal } from './components/cert-modal/cert-modal';
import { MotionService } from './services/motion.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    Nav,
    Hero,
    Projects,
    Tools,
    Products,
    Experience,
    Contact,
    CertModal,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements AfterViewInit, OnDestroy {
  private readonly motion = inject(MotionService);

  ngAfterViewInit(): void {
    // 平滑捲動（減少動態模式下不會載入 Lenis）
    this.motion.initSmoothScroll();
    // 畫面不會動的環境改回靜態排版
    this.motion.watchHealth();
  }

  ngOnDestroy(): void {
    this.motion.destroy();
  }
}
