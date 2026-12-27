/**
 * 把網站用到的字列進 index.html 的字體網址，Google Fonts 就只給這些字：
 * 整套思源黑體要下載 1.4MB，只挑用到的大約 160KB。
 *
 * npm start／build／deploy 前會自動執行，改了文案不用另外處理。
 * 開發伺服器開著時新打的字會先用系統字體顯示，重開就正常。
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const page = join(root, 'src/index.html');

const files = readdirSync(join(root, 'src/app'), { recursive: true })
  .filter((f) => /\.(ts|html)$/.test(f))
  // 還沒放上網站的問 AI 不算
  .filter((f) => !/[\\/]ask[\\/]|assistant\.service/.test(f));

// 英數和半形標點全部都要，中文只收程式裡出現過的（註解不算）
const chars = new Set(Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)));
for (const f of files) {
  const source = readFileSync(join(root, 'src/app', f), 'utf8')
    .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$|\s\/\/\s.*$/gm, '');
  for (const c of source) if (c > '~' && c !== '\uFEFF') chars.add(c);
}

// 中文直接放進網址，瀏覽器會自己編碼；半形符號在網址或 HTML 裡有特殊意義，要先編好
const text = [...chars].sort().map((c) => (/[\w\u0080-\uFFFF]/.test(c) ? c : `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('');

const before = readFileSync(page, 'utf8');
const pattern = /(fonts\.googleapis\.com\/css2\?[^"]*?&text=)[^"&]*/;
if (!pattern.test(before)) throw new Error('index.html 裡找不到字體網址的 &text=');
const after = before.replace(pattern, (_, head) => head + text);
if (after !== before) writeFileSync(page, after);
console.log(`[font-text] ${chars.size} 個字${after === before ? '，沒有變動' : '，已更新 index.html'}`);
