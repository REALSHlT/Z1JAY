/**
 * 把 Snapbrify 匯出的一組貼圖，烘成 AI 產品區用的長條素材。
 *
 *   node tools/bake-maps.mjs <貼圖資料夾>
 *
 * 來源是 Blender 外掛的快取格式：*_basecolor.png、*_normal.png、*_orm.png、*_height.png。
 * ORM 一張拆成三張（R = AO、G = 粗糙度、B = 金屬度）。
 * 每張各出兩個版本：raw 原色、duo 雙色（算法和 app.html 的 #duo 濾鏡相同，
 * 先烘好是因為長條每一幀都在改形狀，即時跑濾鏡會掉幀）。
 *
 * 貼圖要左右重複鋪滿整個畫面，但 Normal 和 Height 的左右邊不一定接得起來，
 * 所以先把右邊 OVERLAP px 疊到左邊，沿著差異最小的路徑接起來；六張共用同一條路徑。
 */
import sharp from 'sharp';
import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) {
  console.error('用法：node tools/bake-maps.mjs <貼圖資料夾>');
  process.exit(1);
}
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/assets/images/maps');
await mkdir(OUT, { recursive: true });

const files = await readdir(src);
const load = async (suffix) => {
  const file = files.find((f) => f.endsWith(`_${suffix}.png`));
  if (!file) throw new Error(`找不到 *_${suffix}.png`);
  return sharp(path.join(src, file)).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
};
const OVERLAP = 120;
/** 接縫兩側各柔化幾 px */
const FEATHER = 5;

const [base, normal, orm, height] = await Promise.all(['basecolor', 'normal', 'orm', 'height'].map(load));

const channel = ({ data, info }, c) => {
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 3) out[i] = out[i + 1] = out[i + 2] = data[i + c];
  return { data: out, info };
};

/** 暗到亮：#141414 → #1f4a4c → #a3bab8 → #f1f1ee */
const STOPS = [[20, 20, 20], [31, 74, 76], [163, 186, 184], [241, 241, 238]];
const duotone = ({ data, info }) => {
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 3) {
    const t = ((data[i] * .213 + data[i + 1] * .715 + data[i + 2] * .072) / 255) * 3;
    const k = Math.min(2, Math.floor(t));
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(STOPS[k][c] + (STOPS[k + 1][c] - STOPS[k][c]) * (t - k));
  }
  return { data: out, info };
};

/** 每一列從哪一個 x 開始換成左邊的內容（最小誤差切割，逐列往下累加） */
const seam = (() => {
  const { width: w, height: h } = base.info;
  const from = w - OVERLAP;
  const cost = Array.from({ length: h }, (_, y) => Float64Array.from({ length: OVERLAP }, (_, x) => {
    const a = (y * w + from + x) * 3;
    const b = (y * w + x) * 3;
    let e = 0;
    for (const { data } of [base, normal, height]) {
      for (let c = 0; c < 3; c++) e += (data[a + c] - data[b + c]) ** 2;
    }
    return e;
  }));
  const best = (row, x) => {
    let k = x;
    if (x > 0 && row[x - 1] < row[k]) k = x - 1;
    if (x < OVERLAP - 1 && row[x + 1] < row[k]) k = x + 1;
    return k;
  };
  for (let y = 1; y < h; y++) for (let x = 0; x < OVERLAP; x++) cost[y][x] += cost[y - 1][best(cost[y - 1], x)];
  const path = new Array(h);
  // 起點離兩端留一點距離，柔化才有空間
  path[h - 1] = cost[h - 1].reduce((k, v, x) => (x >= FEATHER && x < OVERLAP - FEATHER && v < cost[h - 1][k] ? x : k), OVERLAP >> 1);
  for (let y = h - 2; y >= 0; y--) path[y] = best(cost[y], path[y + 1]);
  return path;
})();

const wrap = ({ data, info }) => {
  const { width: w, height: h } = info;
  const W = w - OVERLAP;
  const out = Buffer.alloc(W * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < W; x++) {
      // 0 = 用右邊那一段，1 = 用原本的左邊
      const t = x >= OVERLAP ? 1 : Math.min(1, Math.max(0, (x - seam[y] + FEATHER) / (2 * FEATHER)));
      for (let c = 0; c < 3; c++) {
        const here = data[(y * w + x) * 3 + c];
        const there = x < OVERLAP ? data[(y * w + W + x) * 3 + c] : here;
        out[(y * W + x) * 3 + c] = Math.round(there + (here - there) * t);
      }
    }
  }
  return { data: out, info: { ...info, width: W } };
};

const maps = {
  base, normal, height,
  ao: channel(orm, 0),
  roughness: channel(orm, 1),
  metallic: channel(orm, 2),
};

await Promise.all(Object.entries(maps).flatMap(([name, source]) => {
  const map = wrap(source);
  return   Object.entries({ raw: map, duo: duotone(map) }).flatMap(([kind, { data, info }]) => {
    const img = () => sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } });
    return [
      img().avif({ quality: 50, effort: 6 }).toFile(path.join(OUT, `${name}-${kind}.avif`)),
      img().webp({ quality: 74, effort: 5 }).toFile(path.join(OUT, `${name}-${kind}.webp`)),
    ];
  });
}));
for (const f of (await readdir(OUT)).sort()) console.log(f.padEnd(22), (await sharp(path.join(OUT, f)).metadata()).width);
