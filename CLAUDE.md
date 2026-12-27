# Z1JAY 作品集 — 開發指南

一頁式作品集（Angular 21 standalone + SCSS，沒有用 CSS 框架），
部署在 GitHub Pages（main 分支根目錄直接就是 build 產物 + `portfolio/` 原始碼）。
AI 助手走 Cloudflare Workers（`worker/`），目前沒有放上網站。

## 常用指令（PowerShell 5.1，不能用 `&&`）

```powershell
npm --prefix portfolio start          # dev server（port 4200）
npm --prefix portfolio run build      # 只用來確認編得過，產物不能拿去部署
npm --prefix portfolio run images     # sharp 產生 AVIF/WebP/JPG 變體
npm --prefix portfolio run deploy     # 部署用：以 /Z1JAY/ 建置並複製到 repo 根目錄
npm --prefix worker run deploy        # 部署 Cloudflare Worker
```

⚠️ 部署只能用 `run deploy`。拿 `run build` 的產物去跑 `publish.mjs`，網址前綴會錯，整站白屏：
一般 build 的前綴是 `/`，線上會到網域根目錄找 JS，全部 404（2026-08 發生過）。
推送前確認根目錄 `index.html` 裡是 `<base href="/Z1JAY/">`。

⚠️ `publish.mjs` 會**清空根目錄中不在 KEEP 白名單的所有檔案**再複製產物。
根目錄要新增任何非產物檔案，必須同步加進它的 KEEP 清單，否則下次部署就被刪。

## 架構速覽

- `portfolio/src/app/data/config.ts` — **所有內容的單一事實來源**（導覽、作品、工具、
  產品、經歷、聯絡、文案）。改內容先來這裡，不要進模板找字串。
- `portfolio/src/app/data/images.ts` — 圖片註冊表。**新圖片一定要在這裡登記**
  （寬高 + 變體），否則 `app-img` 會警告並跳過尺寸屬性。
- `portfolio/src/styles.scss` — 重設瀏覽器預設、顏色與間距變數、共用元件：
  `.cta`（唯一的實心按鈕）、`.frost`（毛玻璃）、`.textlink`、`.sec-title`、`.shot`、`.rail`、`.sr-only`。
  重設只涵蓋站上有用到的標籤，用到新的標籤（如 `dl`、`table`）要自己補。
- 分享連結的預覽：文字在 `portfolio/src/index.html`，圖是 `public/assets/share-cover.jpg`，原稿在 `tools/share-cover.html`。
  換圖時連檔名一起換，不然各平台會繼續用舊的快取。
- 字體只載網站用到的字：`tools/font-text.mjs` 掃過 `src/app` 後把字填進 `index.html` 的字體網址，
  start／build／deploy 前自動執行。開發中新打的字若變成系統字體，重開 dev server 就好。
- `worker/src/index.js` — AI proxy（角色清洗、指令階層防護、每日預算上限、Turnstile）。

## 捲動動畫

- **`MotionService`**（`services/motion.service.ts`）— 全站唯一 rAF 迴圈：驅動 Lenis 平滑捲動、
  跑所有場景（先全部 read 再全部 write，避免逐場景強制 reflow）。元件用 `addScene({ read, write })` 掛進來。
  迴圈啟動時在 `<html>` 加 `motion-ok`；`watchHealth()` 只在「前景且穩定、rAF 仍一秒沒跳」
  時才拆掉它，rAF 恢復跳動會自我修復。
- **`appScene=".選擇器"` 指令** — 把這一區捲進來多少寫成 CSS 變數 `--p`（0–1），直接寫在選到的元素上，動畫用 `calc(var(--p) …)` 寫在 CSS。
- 驅動源是捲動位置，所以天生可倒放。規約：
  - `var(--p, 預設值)`，預設值＝動畫終點狀態（JS 掛掉或減少動態時，版面停在可讀的樣子）
  - 會動的部分全部包在 `html.motion-ok` 下（元件裡寫 `:host-context(html.motion-ok)`）
- 每一幀都會改的東西，照這兩條做，不然低階手機會掉幀：
  - `--p`、`--q`、`--rail` 在 `styles.scss` 登記成不往下繼承，要寫在**用到它的元素**上，不要寫在整區上。
    一般變數一改，底下每個子孫的樣式都要重算。元素很多時，直接寫 `clip-path`、`opacity` 這類屬性最快。
  - Anybody 的字寬和字級每一幀變動時要**取整到固定級距**，剩下的差距用 `transform` 補（`products.ts` 的 `STRETCH_STEP`、
    `experience.ts` 的 `SIZE_STEP`）。每個沒出現過的字寬，瀏覽器都要重造一份字體。
- 每一區上方的留白都要比頂欄（64px）高，錨點直接對齊區塊頂端。

### 首屏大字舞台（`components/hero/`）

- `letters.ts` — 純計算：可伸縮字形、四種構圖、捲動進度 → 每個字的位置。
- `letter-renderer.ts` — WebGL 繪製層，直接寫 WebGL2，不用 three.js。字是純平面，不加厚度、光影。
- `hero.ts` — 掛進 MotionService 迴圈（不自己開 rAF），算伸縮、玻璃片、文案淡入淡出。
  WebGL 載好前或不支援時用同形狀的 SVG 頂著；減少動態模式只畫靜態的第一個構圖。
- 文案、玻璃片、字裡放哪些圖都在 `config.ts` 的 `STAGE`。
- 頂欄在前三個構圖收在畫面上方，演到最後一段文案才滑進來（`nav.ts` 的 `LAST_SCENE`）。
  所以前三個構圖的大字可以頂到畫面上緣，最後一個要讓出頂欄的高度。減少動態模式的頂欄一直都在。

### 3D 動畫展牆（`components/projects/`）

- 內容在 `config.ts` 的 `ANIMATION`（早期作品沿用 `EARLY_WORKS`，點開才顯示）；
  每張圖的位置在 `projects.ts` 的 `WALL`／`EARLY`，**順序要和內容一致**，增減時兩邊一起改。
- 位置單位是 `--u`＝牆高的 1%，整面牆跟著螢幕高度縮放；寬版與手機各一套位置。
- 可重用的兩塊，工具區也用它們：
  - `app-shot`（`components/shared/shot.ts`）— 雙色縮圖，滑過還原原色；觸控是捲到中間還原。濾鏡 `#duo` 在 `app.html`。
  - `appRail`（`directives/rail.directive.ts`）— 可拖曳的長軌道，慣性、方向鍵、拖完擋 click；捲到哪裡寫成 `railDrift` 選到那個元素的 `--rail`。
    給 `railStops`（選擇器）就多了對齊點：每一項離中央幾格寫成 `--q`，`nearest()` 是目前中央那一項。

### Blender 工具弧形牆（`components/tools/`）

- 內容在 `config.ts` 的 `BLENDER_TOOLS`。圖依工具接成一條軌道，彎曲全部由 `--q` 在 tools.scss 算出來。
- 一進來停在第一個工具的**最後**一張，旁邊就是第二個工具的第一張 — 兩張都要放最有代表性的。
  只有一個工具時停在正中間那張，名字也不做成按鈕。
- 還沒完成的專案不放上網站。`portfolio/design/`（草稿、參考截圖、先不公開的圖）不進 git。
- 黑底區塊在 `<section>` 標 `data-dark`，頂欄捲到上面時會自動換成深色玻璃、白字。

### AI 產品（`components/products/`）

- 內容在 `config.ts` 的 `AI_PRODUCTS`。
- Snapbrify：六層貼圖疊在同一個位置，每幀只改 `clip-path` 的左緣，切線兩側的圖案才對得上。
  下面的大字和長條共用同一個焦點，`fitWord()` 算出每個字母的寬度，總寬固定等於滿版。
- 貼圖在 `public/assets/images/maps/`，用 `node tools/bake-maps.mjs <資料夾>` 從 Snapbrify 的
  Blender 外掛快取（`~/SnapbrifyTextures/<專案>/`）產生，不走 `images.ts`。

### 經歷（`components/experience/`）

- 內容在 `config.ts` 的 `CAREER`：一年一列，`main` 收合時也看得到，`others` 展開才看得到。年份要連續，不留空白。
- 五個年份一樣寬，只有高度會變：字級決定高度，再反推 Anybody 的字寬補滿欄寬，所以筆畫不會變形。
- 不釘住畫面。展開量總和固定是 1，整疊高度不變；每捲過約一列的高度換一年，展開的那年才會停在原位。
- 證書放大用 `CertModalService.open(網址, 說明)`，本體是原生 `<dialog>`。

### 聯絡（`components/contact/`）

- 聯絡是最後一個畫面，沒有頁尾。五個大字沿用首屏的 `letters.ts`，用 SVG 畫，不開第二個 WebGL。
- 信箱那行的字級照欄寬算到剛好撐滿，換信箱時 contact.scss 的兩個 `cqw` 要重算。

### 問 AI（`components/ask/`，**目前沒有放上網站**）

本人說先不放，之後統一處理。程式碼留著，沒有人引用，所以不會打包。
要放回去：`app.html` 加 `<app-ask>`、`app.ts` 引入 `Ask`；聯絡區若要按鈕，按下去執行 `AssistantService.open.set(true)`。

- 邏輯在 `services/assistant.service.ts`：每次提問都附上一份由 `config.ts` 整理的資料，
  所以改網站內容，AI 的回答就跟著改，不用重新部署 Worker。給模型的規定要接在問題**後面**，放前面小模型不聽。
- Worker 只收正式網址送來的請求，在 localhost 按送出一定會顯示連不上。
- 右下角按鈕在 `ask.ts` 的 `BUSY` 那幾區會收走，因為那裡右下角已經有別的東西。

## 地雷（都踩過了，不要再踩）

1. **`overflow-x: hidden` 只能放 `html`，不能放 `body`** — body 設了會變成捲動容器，
   全站 `position: sticky`（首屏、AI 產品、聯絡）失效。根元素是特例。
2. 區塊內要用 sticky 的話，**該 section 不能有 `overflow: hidden`**，要裁切用 `overflow: clip`。
3. **背景分頁的 rAF 是凍結的** — 任何「幾秒內沒動靜就判定失效」的邏輯都要先確認
   `document.visibilityState === 'visible'`，否則 Ctrl+點開站的使用者會被誤殺。
4. `.frost` 不可用 opacity 淡出 — 半透明時後面銳利的字會透出來，要收就整片移走。
5. 拖曳後要擋 click，得在 **window** 的捕獲階段擋 — MotionService 在 document 捕獲階段就接手頁內連結了。

## 內容待辦（等本人確認，不要擅自補）

1. AI 助手怎麼處理。放回去之前，Worker 裡的人設要先更新，現在還是改版前的內容。

## 慣例

- Commit 訊息：繁體中文，`type: 描述`（feat/fix/perf…）。**未經本人說「commit／推上去」不 commit。**
- 文案語氣：講「我做了什麼」，不先否定自己；避免論文腔（如「佐證」）與 AI 腔的用詞。
- 內容變更 = 改 `config.ts`；版面變更 = 各元件的模板與 SCSS；不要在模板裡硬編內容。
