import { Injectable, signal } from '@angular/core';
import { ANIMATION, ASSISTANT, BLENDER_TOOLS, AI_PRODUCTS, CAREER, LINKS } from '../data/config';

export type Turn = { question: string; answer: string };

/** Worker 一次最多收 8 則：資料和約定佔 2 則，再加前兩輪問答和這一題，共 7 則 */
const KEEP_TURNS = 2;
const TIMEOUT_MS = 30_000;

/**
 * 接在問題後面給模型看的規定。小模型最聽最後讀到的話：
 * 放在前面的話，它會用「我」自稱成本人，也會替沒寫到的事編答案。
 */
const RULES = '（回答規定：林子傑一律稱「他」，不要說「我」。資料沒寫到的，就說網站上沒有提到，不要猜。）';
const RULES_EN = '(Rules: answer in English only. Refer to him as "he", never "I". '
  + 'If the notes do not mention something, say the site does not mention it. Do not guess.)';
const HAS_CHINESE = /[\u3400-\u9fff]/;

type Message = { role: 'user' | 'assistant'; content: string };

/**
 * 問 AI 關於我。
 *
 * Worker 端的人設只記得幾項主要經歷，所以每次提問都附上一份由 config.ts 整理出來的資料，
 * 網站內容改了，AI 的回答就跟著改，不必重新部署 Worker。
 * 對話只留在這個分頁的記憶體裡，重新整理就清空。
 */
@Injectable({ providedIn: 'root' })
export class AssistantService {
  /** 面板開著 */
  readonly open = signal(false);
  readonly turns = signal<readonly Turn[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');

  /** 回傳有沒有問成功；失敗時那一題會收回，原因在 error */
  async ask(question: string): Promise<boolean> {
    if (this.busy()) return false;
    const before = this.turns();
    this.error.set('');
    this.busy.set(true);
    this.turns.set([...before, { question, answer: '' }]);
    try {
      const answer = await this.send([
        { role: 'user', content: facts() },
        { role: 'assistant', content: '好，我照這份資料回答。' },
        ...before.slice(-KEEP_TURNS).flatMap((t): Message[] => [
          { role: 'user', content: t.question },
          { role: 'assistant', content: t.answer },
        ]),
        { role: 'user', content: `${question}\n\n${HAS_CHINESE.test(question) ? RULES : RULES_EN}` },
      ]);
      this.turns.set([...before, { question, answer: answer || ASSISTANT.blank }]);
      return true;
    } catch (e) {
      this.turns.set(before);
      this.error.set(e instanceof Refused ? e.message : ASSISTANT.offline);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private async send(messages: Message[]): Promise<string> {
    const res = await fetch(`${ASSISTANT.worker}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await res.json();
    // 問太快或今天的額度用完，Worker 會附上可以直接給人看的中文
    if (!res.ok) throw typeof data.message === 'string' ? new Refused(data.message) : new Error(`HTTP ${res.status}`);
    // 人設裡教過模型用 [IMAGE: …] 要求生圖，這裡不畫圖，拿掉
    return String(data.response ?? '').replace(/\[IMAGE:[^\]]*\]/gi, '').trim();
  }
}

class Refused extends Error {}

/** 網站目前的內容，整理成給模型看的清單 */
function facts(): string {
  const projects = ANIMATION.pieces.flatMap(({ project: p }) => (p ? [`- ${p.title}：${p.kind}。${p.role}`] : []));
  const career = CAREER.years.map(({ year, main, others }) =>
    `- ${year}：${[main, ...others].map((e) => `${e.title}（${e.where}）`).join('；')}`);
  const { label, when, items } = CAREER.certs;
  return [
    '【資料】這是林子傑作品集網站目前的內容，回答時以這份為準，沒寫到的就說不清楚：',
    '3D 作品：',
    '- 《The Gentle Trigger》：獨立完成的碩士畢業動畫，建模、材質、綁定、動畫、燈光、算圖、後製都是他做的',
    ...projects,
    'Blender 工具：', ...BLENDER_TOOLS.tools.map((t) => `- ${t.name}：${t.text}`),
    'AI 產品：', `- ${AI_PRODUCTS.snapbrify.name}：${AI_PRODUCTS.snapbrify.text}`,
    '經歷：', ...career,
    `證照：${label} ${items.map((i) => i.label).join('、')}（${when}）`,
    `聯絡：${LINKS.social.email.replace('mailto:', '')}`,
  ].join('\n');
}
