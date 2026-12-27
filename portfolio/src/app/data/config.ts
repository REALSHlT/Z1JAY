// Centralized links used throughout the portfolio
export const LINKS = {
  projects: {
    gentleTrigger: 'https://archive.org/details/the-gentle-trigger-trailer',
    dominoStory:   'https://www.youtube.com/watch?v=FOZQS3OSPgU&t=1s',
    order:         'https://youtu.be/E10dBYbr2Ck',
    whereIsNoddy:  'https://www.youtube.com/watch?v=lTqd_apnuCw',
  },
  social: {
    instagram:  'https://www.instagram.com/z_jay_0723',
    email:      'mailto:w6619willy@gmail.com',
    sketchfab:  'https://sketchfab.com/z1jay.FollwMyInstagram',
    artstation: 'https://www.artstation.com/z_jay',
  },
  platforms: {
    snapbrify:        'https://snapbrify.com/',
    snapbrifyAddon:   'https://github.com/IMTDGo/snapbrify-blender',
  },
} as const;

// ── 導覽 ─────────────────────────────────────────────────────────────────────
/** 頂欄連結，順序就是頁面順序。id 對應各區塊 <section> 的 id */
export const NAV_LINKS: { id: string; label: string }[] = [
  { id: 'work',       label: '動畫' },
  { id: 'tools',      label: '工具' },
  { id: 'products',   label: 'AI' },
  { id: 'experience', label: '經歷' },
  { id: 'contact',    label: '聯絡' },
];

// ── 首屏大字舞台 ─────────────────────────────────────────────────────────────
/** 放進字母裡的作品：data/images.ts 的鍵，以及窄幅裁切時要保住的水平位置（0–1） */
export type LetterArt = { image: string; focus: number };

export type StagePane = {
  title: string;
  /** 手機上不顯示 */
  note: string;
  /** 點下去要到的區塊 id */
  target: string;
  /** 滑鼠停在這片玻璃上時，Z 1 J A Y 依序換成這五張 */
  letters: LetterArt[];
};

export type Stage = {
  /** 每個元素是一行 */
  title: string[];
  cta: { label: string; target: string };
  panes: StagePane[];
  /** 沒有停在玻璃上時，游標經過字母露出的作品 */
  letters: LetterArt[];
  /** 往下捲依序換上的三段話，各配一種大字構圖 */
  scenes: { title: string[]; text: string }[];
};

export const STAGE: Stage = {
  title: ['林子傑，做 3D，', '也做讓 3D 更快的工具。'],
  cta: { label: '看作品', target: 'work' },
  panes: [
    {
      title: '3D 動畫',
      note: 'The Gentle Trigger、骨牌物語',
      target: 'work',
      letters: [
        { image: 'tgt-court', focus: .3 },
        { image: 'tgt-npr', focus: .5 },
        { image: 'tgt-water', focus: .16 },
        { image: 'tgt-hand', focus: .5 },
        { image: 'tgt-rooftop', focus: .8 },
      ],
    },
    {
      title: 'Blender 工具',
      note: 'Paintopo',
      target: 'tools',
      letters: [
        { image: 'paintopo-front', focus: .7 },
        { image: 'paintopo-half', focus: .5 },
        { image: 'paintopo-draw', focus: .7 },
        { image: 'paintopo-points', focus: .8 },
        { image: 'paintopo-fill', focus: .4 },
      ],
    },
    {
      title: 'AI 產品',
      note: 'Snapbrify',
      target: 'products',
      letters: [
        { image: 'snapbrify-sphere', focus: .35 },
        { image: 'snapbrify-cube', focus: .5 },
        { image: 'snapbrify-sphere', focus: .6 },
        { image: 'snapbrify-cube', focus: .4 },
        { image: 'snapbrify-sphere', focus: .5 },
      ],
    },
  ],
  letters: [
    { image: 'tgt-court', focus: .3 },
    { image: 'tgt-npr', focus: .5 },
    { image: 'tgt-water', focus: .16 },
    { image: 'paintopo-front', focus: .7 },
    { image: 'tgt-rooftop', focus: .8 },
  ],
  scenes: [
    {
      title: ['整支動畫，', '一個人做完。'],
      text: '《The Gentle Trigger》從建模、材質、綁定、動畫，到燈光、算圖、後製，都是我做的。',
    },
    {
      title: ['重複的手工，', '寫成工具。'],
      text: '用 Python 寫 Blender 外掛，讓電腦去做那些一再重複的步驟。',
    },
    {
      title: ['AI 做進流程，', '也做成產品。'],
      text: 'Snapbrify 把一張照片變成整組 3D 材質，網站已經上線，也有 Blender 外掛。',
    },
  ],
};

// ── Blender 工具 ─────────────────────────────────────────────────────────────
export type BlenderTool = {
  name: string;
  text: string;
  links: { label: string; link: string }[];
  /** 弧形牆上的圖（16:10），依序由左到右；image 是 data/images.ts 的鍵，alt 也直接顯示在圖下方 */
  shots: { image: string; alt: string }[];
};

/**
 * 我寫的 Blender 外掛。第一個工具的最後一張和第二個工具的第一張相鄰，
 * 也是一進來停的位置，兩張都挑最能代表自己的。
 */
export const BLENDER_TOOLS: { title: string; tools: BlenderTool[] } = {
  title: 'Blender 工具',
  tools: [
    {
      name: 'Paintopo',
      text: '直接在高模上畫出佈線。畫一圈封閉的線，裡面自動填成四邊形。開源，附六分鐘教學。',
      links: [
        { label: '看教學影片', link: 'https://youtu.be/k-Qcj2KVfnY' },
        { label: 'GitHub',     link: 'https://github.com/IMTDGo/Paintopo' },
      ],
      shots: [
        { image: 'paintopo-points', alt: '在高模上另外鋪一小片' },
        { image: 'paintopo-draw',   alt: '畫線圍出範圍，格子先預覽給你看' },
        { image: 'paintopo-front',  alt: '左半是高模，右半是重新佈線的結果' },
        { image: 'paintopo-fill',   alt: '補洞，填之前先看預覽' },
        { image: 'paintopo-half',   alt: '俯看頭頂，鋪好的那一半' },
      ],
    },
  ],
};

// ── 早期作品 ─────────────────────────────────────────────────────────────────
export type EarlyWork = {
  /** data/images.ts 的鍵 */
  image: string;
  title: string;
  note: string;
};

/**
 * 2021–2022 的練習與習作。
 * ⚠️ 這些專案的原始檔已經沒有了，畫面只剩下當年發在 Instagram 上的版本 —
 * 因此最大只有 640px，不要拿去做大圖或首屏，只適合縮圖。
 * 接在 3D 動畫展牆後面，點開才顯示；位置表在 projects.ts 的 EARLY，順序要一致。
 */
export const EARLY_WORKS: EarlyWork[] = [
  { image: 'ig-toothless',     title: '無牙仔',       note: '角色綁定與動畫測試' },
  { image: 'ig-toothless-rig', title: '無牙仔 · 骨架', note: '同一角色的骨架與控制器配置' },
  { image: 'ig-vending',       title: '飲料販賣機',   note: '硬表面建模與貼圖，含自製招牌圖樣' },
  { image: 'ig-boot',          title: '皮靴',         note: '皮革材質、縫線細節與棚燈打光' },
  { image: 'ig-face',          title: '造型與機械',   note: '風格化造型搭配機械角色' },
  { image: 'ig-train',         title: '車廂',         note: '手繪風格的場景與光線' },
  { image: 'ig-doll',          title: '布偶',         note: '布料垂墜與戶外光' },
  { image: 'ig-snowman',       title: '雪人',         note: '雪地材質與環境光' },
  { image: 'ig-scroll',        title: '卷軸',         note: '早期的材質與形變練習' },
  { image: 'ig-workshop',      title: '紙紮工坊',     note: '實體製作現場 — 數位模型落地成紙材結構' },
];


// ── AI 產品 ─────────────────────────────────────────────────────────────────────
/**
 * maps 的 id 對應 public/assets/images/maps/ 的檔名（tools/bake-maps.mjs 產生），
 * 順序就是長條由左到右的順序。
 */
export const AI_PRODUCTS = {
  title: 'AI 產品',
  snapbrify: {
    name: 'Snapbrify',
    text: '把一張照片變成六張 PBR 貼圖，全部在瀏覽器裡算完，已經上線。用 Blender 外掛登入，整組材質會自動接好。',
    link: { label: '打開 Snapbrify', url: LINKS.platforms.snapbrify },
    addon: { label: 'Blender 外掛', url: LINKS.platforms.snapbrifyAddon },
    maps: [
      { id: 'base',      name: 'Base Color', note: '表面原本的顏色' },
      { id: 'normal',    name: 'Normal',     note: '表面的凹凸朝哪個方向' },
      { id: 'ao',        name: 'AO',         note: '縫隙裡照不到光的地方' },
      { id: 'roughness', name: 'Roughness',  note: '哪裡粗糙，哪裡反光' },
      { id: 'metallic',  name: 'Metallic',   note: '是不是金屬。草不是，所以全黑' },
      { id: 'height',    name: 'Height',     note: '高低差，越白越高' },
    ],
  },
};

// ── 作品 ─────────────────────────────────────────────────────────────────────
/** 3D 動畫展牆上的一張圖 */
export type WallPiece = {
  /** data/images.ts 的鍵 */
  image: string;
  /** 圖片說明；沒有 project 時也直接顯示在圖下方 */
  alt: string;
  /** 畫框寬高比，要裁切時才給 */
  ratio?: number;
  /** 這張圖代表一個獨立的作品 */
  project?: {
    title: string;
    kind: string;
    /** 我在這個專案負責什麼 — 招募者最想知道的一行 */
    role: string;
    link: string;
    linkLabel: string;
  };
};

/**
 * 前七張是《The Gentle Trigger》的成品影格，取自 03.3D/04.render。
 * 本作有一個較早的版本《Where do we stand》，兩版共用部分鏡頭，
 * 因此影格同時取自兩個專案 —— 依站主指示一律視為同一件作品。
 *
 * 增減或調換順序時，components/projects/projects.ts 的 WALL 位置表要一起改。
 */
export const ANIMATION: {
  title: string[];
  intro: string;
  cta: { label: string; link: string };
  pieces: WallPiece[];
  early: { open: string; close: string };
} = {
  title: ['3D 動畫', '與場景'],
  intro: '前七張都來自《The Gentle Trigger》，我獨立完成的碩士畢業動畫。左右拖著看。',
  cta: { label: '看預告片', link: LINKS.projects.gentleTrigger },
  pieces: [
    { image: 'tgt-court',        alt: '法庭，角色與室內光' },
    { image: 'tgt-water',        alt: '海面，水體與泡沫' },
    { image: 'tgt-npr',          alt: '水桶，描邊與半調網點' },
    { image: 'tgt-hand',         alt: '水下的手' },
    { image: 'tgt-bottle',       alt: '打翻的液體與玻璃' },
    { image: 'tgt-rooftop',      alt: '黃昏頂樓，體積雲' },
    { image: 'TheGentleTrigger', alt: '走廊' },
    {
      image: 'maxresdefault',
      alt: '《骨牌物語》的海報，四個孩子坐在矮牆上舉起手中的骨牌',
      ratio: 0.705,
      project: {
        title: '《骨牌物語》',
        kind: '3D 動畫，台中市政府',
        role: '以 Geometry Nodes 程序化生成骨牌，部分鏡頭採物理模擬；並負責建模、材質、渲染與動態',
        link: LINKS.projects.dominoStory,
        linkLabel: '看影片',
      },
    },
    {
      image: 'Order',
      alt: '《Order》的遊戲開始畫面，巨石之間有石階通往一扇門',
      project: {
        title: '《Order》',
        kind: '聲音辨識遊戲，Unreal Engine 5',
        role: '完全獨立製作，美術資產與遊戲實作',
        link: LINKS.projects.order,
        linkLabel: '看影片',
      },
    },
    {
      image: 'noddy',
      alt: '《Where is Noddy?》的標題畫面，昏暗的房間裡有一台舊電視',
      project: {
        title: '《Where is Noddy?》',
        kind: 'VR 動畫，高雄電影節',
        role: '參與動態捕捉現場錄製，以及後續資料精修（釘腳、修順、節奏、穿插修復）',
        link: LINKS.projects.whereIsNoddy,
        linkLabel: '看影片',
      },
    },
  ],
  early: { open: '還有早期的練習', close: '收起早期的練習' },
};

// ── 經歷 ─────────────────────────────────────────────────────────────────────
/** 可以放大看的證明：data/images.ts 的鍵 */
export type Proof = { label: string; image: string; alt: string };

export type CareerEntry = {
  title: string;
  /** 單位與期間，寫在標題下面 */
  where: string;
  text?: string;
  proof?: Proof;
};

export type CareerYear = {
  year: string;
  /** 收合時也看得到的那一筆 */
  main: CareerEntry;
  others: CareerEntry[];
};

/**
 * 由新到舊，一年一列，五年連續不留空白 — 招募者掃履歷時第一個找的就是斷點。
 * `main` 是那一年最有份量的事，其餘展開才看得到。
 */
export const CAREER: { title: string; years: CareerYear[]; certs: { label: string; when: string; items: Proof[] } } = {
  title: '經歷',
  years: [
    {
      year: '2026',
      main: {
        title: '3D 動畫與 AI 工作流程開發',
        where: '寶成國際集團，1 月至今',
        text: '負責 3D 動畫製作，涵蓋動態、PBR 渲染與燈光、後製，並建置生成式 AI 工作流程。',
      },
      others: [
        {
          title: 'Snapbrify',
          where: '個人產品，4 月至今',
          text: '自學前後端，獨力完成並營運，包含帳號、配額、瀏覽器裡的 AI 推論與 Blender 外掛。',
        },
      ],
    },
    {
      year: '2025',
      main: {
        title: '3D 列印與紙紮工程',
        where: '義聖香，8 月到 9 月',
        text: '從 3D 建模、輸出刀檔到實體製作，做出紙紮車輛與道具。',
      },
      others: [
        { title: '重製作品集', where: '10 月到 12 月' },
        { title: '義務役四個月', where: '上半年' },
        { title: '取得碩士學位', where: '1 月' },
      ],
    },
    {
      year: '2024',
      main: {
        title: '碩士畢業製作《The Gentle Trigger》',
        where: '嶺東科技大學數位媒體設計系',
        text: '把電車難題的兩難做成 3D 動畫，並完成論文「《以柔膛問心》之 3D 動畫創作論述」。',
      },
      others: [],
    },
    {
      year: '2023',
      main: {
        title: '3D 互動講師',
        where: '勞動部勞動力發展署，6 月到 9 月',
        text: '132 小時課程，教 Maya、Unreal Engine 與元宇宙場景設計。',
        proof: {
          label: '看服務證明',
          image: 'ling-tung-teaching-cert',
          alt: '嶺東科技大學推廣教育部服務證明，132 小時課程講師，2023 年 6 月 15 日至 9 月 1 日',
        },
      },
      others: [
        {
          title: '兩篇論文',
          where: '「AI 動態捕捉技術對 3D 動畫流程影響之技術報告書」、「語音辨識對遊玩意願之影響——以遊戲 ORDER 為例」',
        },
      ],
    },
    {
      year: '2022',
      main: {
        title: '高中教師',
        where: '嶺東高中、台中高工、明台高中，到 2024 年',
        text: '大學畢業那年開始任教，同時攻讀碩士。',
      },
      others: [{ title: '大學畢業', where: '嶺東科技大學數位媒體設計系' }],
    },
  ],
  certs: {
    label: 'Autodesk Certified Professional',
    when: '2020 年',
    items: [
      { label: 'Maya', image: 'autodesk-maya-cert', alt: 'Autodesk Certified Professional: Maya，2020 年 11 月 15 日' },
      { label: '3ds Max', image: 'autodesk-3dsmax-cert', alt: 'Autodesk Certified Professional: 3ds Max，2020 年 12 月 19 日' },
    ],
  },
};

// ── 聯絡 ─────────────────────────────────────────────────────────────────────
export const CONTACT = {
  title: '找我聊聊',
  copyMail: '複製信箱',
  copied: '複製好了',
  links: [
    { label: 'ArtStation', url: LINKS.social.artstation },
    { label: 'Sketchfab',  url: LINKS.social.sketchfab },
    { label: 'Instagram',  url: LINKS.social.instagram },
  ],
};

// ── 問 AI 關於我 ──────────────────────────────────────────────────────────────
/**
 * 目前沒有放上網站（components/ask 沒有掛進 app.html）。
 * 給模型看的資料由 services/assistant.service.ts 從這個檔案的其他內容整理出來。
 */
export const ASSISTANT = {
  worker: 'https://z1jay-ai.z1jay.workers.dev',
  button: '問 AI 關於我',
  /** 右下角的按鈕在手機上只顯示前半 */
  short: '問 AI',
  rest: '\u00a0關於我',
  title: '問我關於他的事',
  samples: ['他做過哪些動畫？', '他寫過哪些 Blender 外掛？', 'Snapbrify 是什麼？'],
  placeholder: '想問什麼',
  thinking: '想一下…',
  blank: '這題我答不上來，直接寫信問他比較快。',
  offline: '現在連不上 AI，等一下再試，或直接寫信給他。',
};
