import { Component } from '@angular/core';
import { ScrollSceneDirective } from '../../directives/scroll-scene.directive';
import { RailDirective } from '../../directives/rail.directive';
import { Shot } from '../shared/shot';
import { BLENDER_TOOLS } from '../../data/config';

/**
 * Blender 工具：一面往內彎的弧形牆，像站在圓形展間中央往外看。
 * 各工具的圖排成同一條軌道，正中間那張屬於哪個工具，下方的名字就拉寬、換成它的說明。
 */
@Component({
  selector: 'app-tools',
  standalone: true,
  imports: [ScrollSceneDirective, RailDirective, Shot],
  templateUrl: './tools.html',
  styleUrl: './tools.scss',
})
export class Tools {
  readonly copy = BLENDER_TOOLS;
  readonly cards = BLENDER_TOOLS.tools.flatMap((t, tool) => t.shots.map((shot) => ({ ...shot, tool })));

  /**
   * 點工具名字時要停在哪張。第一個工具停在它的最後一張、其餘停在第一張 —
   * 也就是兩個工具的交界，一開始就同時看得到兩邊的東西。
   * 只有一個工具時停在正中間那張。
   */
  readonly entry = BLENDER_TOOLS.tools.map((_, tool) => {
    const own = this.cards.map((c) => c.tool);
    if (BLENDER_TOOLS.tools.length === 1) return own.length >> 1;
    return tool === 0 ? own.lastIndexOf(0) : own.indexOf(tool);
  });
}
